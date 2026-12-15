import { z } from "zod";
import type { DeliveryConditions, TickVerdict } from "@pawlr/protocol";
import { answerText, type GraphTransport } from "./graph.js";
import { normalizeWhitespace } from "./text.js";

/**
 * Graphs C-F on OpenServ Graph Sharding: Promise, Control, Watch, Learn.
 * Each was created in the console from packages/verifier/graphs/<name>.prompt.md and is called
 * like Prove. Buyer code checks every answer and wins on any disagreement; none of these graphs
 * can authorize a payment.
 */

export interface GraphCall<T> {
  ok: boolean;
  graphId: string;
  runId: string | null;
  latencyMs: number;
  tokens: number | null;
  data: T | null;
  error?: string;
}

export async function callGraph<T>(deps: { transport: GraphTransport; graphId: string; maxOutputTokens?: number }, input: unknown, schema: z.ZodType<T>): Promise<GraphCall<T>> {
  const raw = await deps.transport({ model: deps.graphId, instructions: JSON.stringify(input), max_output_tokens: deps.maxOutputTokens ?? 3000 });
  const base = { graphId: deps.graphId, runId: raw.runId, latencyMs: raw.latencyMs };
  const usage = (raw.body as { usage?: { input_tokens?: number; output_tokens?: number } } | null)?.usage;
  const tokens = usage ? (usage.input_tokens ?? 0) + (usage.output_tokens ?? 0) : null;
  const fail = (error: string): GraphCall<T> => ({ ...base, ok: false, tokens, data: null, error });
  if (raw.error) return fail(raw.error);
  if (raw.status !== 200) return fail(`HTTP ${raw.status}: ${(raw.body as any)?.error?.message ?? ""}`.trim());
  const ans = answerText(raw.body);
  if (ans.toolCall || !ans.text || (ans.status && ans.status !== "completed")) return fail("no usable answer");
  try {
    const r = schema.safeParse(JSON.parse(ans.text));
    if (!r.success) return fail(`answer does not match the output schema: ${r.error.issues[0]?.path.join(".")}`);
    return { ...base, ok: true, tokens, data: r.data };
  } catch {
    return fail("answer is not JSON");
  }
}

export type GraphDeps2 = { transport: GraphTransport; graphId: string };

// ───────────────────────────── C: PROMISE ─────────────────────────────

export const PromiseOutput = z.object({
  requirements: z.array(z.object({ text: z.string(), source_phrase: z.string(), kind: z.string(), testability: z.enum(["testable", "ambiguous", "untestable"]) })),
  constraints: z.object({ minSentences: z.number().int(), maxSentences: z.number().int(), minKeyTerms: z.number().int(), maxAgeSeconds: z.number().int(), maxTicks: z.number().int() }),
  found: z.array(z.string()),
  clamped: z.array(z.string()),
  overall: z.enum(["ready", "needs_clarification"]),
  task: z.string(),
  rule: z.string(),
  flagged: z.array(z.object({ text: z.string(), source_phrase: z.string(), testability: z.string() })),
  notes: z.array(z.string()),
  steps_run: z.array(z.string()),
});
export type PromiseOutput = z.infer<typeof PromiseOutput>;

export const PROMISE_TASK = "Summarise each section of the supplied document";

export interface PromiseDraft {
  call: Omit<GraphCall<PromiseOutput>, "data">;
  /** Requirements whose source phrase is word for word in the buyer's description. */
  requirements: PromiseOutput["requirements"];
  /** Flagged by the graph, plus any requirement code dropped (not in the buyer's words). */
  flagged: { text: string; source_phrase: string; testability: string }[];
  notes: string[];
  corrections: string[];
  overall: PromiseOutput["overall"];
  /** Fields to put into DeliveryConditions; always within code's bounds. */
  fields: { completion: DeliveryConditions["completion"]; presence: DeliveryConditions["presence"]; maxTicks: number; rule: string };
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n)));

/** Runs Promise and applies code's bounds. Returns null fields on a graph error: the caller keeps its defaults. */
export async function draftPromise(
  input: { description: string; sectionNames: string[]; pricePerTick: string; network: string; asset: string; consoleMaxTicks: number; defaults: { minSentences: number; maxSentences: number; minKeyTerms: number; maxAgeSeconds: number; rule: string } },
  deps: GraphDeps2,
): Promise<PromiseDraft> {
  const c = await callGraph(deps, input, PromiseOutput);
  const { data, ...call } = c;
  const d = input.defaults;
  const maxTicksCap = Math.min(input.consoleMaxTicks, input.sectionNames.length);
  if (!data) {
    return {
      call, requirements: [], flagged: [], notes: [], corrections: [`Promise graph gave no answer (${c.error}); defaults used`], overall: "needs_clarification",
      fields: { completion: { minSentences: d.minSentences, maxSentences: d.maxSentences, minKeyTerms: d.minKeyTerms }, presence: { maxAgeSeconds: d.maxAgeSeconds }, maxTicks: maxTicksCap, rule: d.rule },
    };
  }
  const corrections: string[] = [];
  const desc = normalizeWhitespace(input.description).toLowerCase();
  const inWords = (p: string) => !!p.trim() && desc.includes(normalizeWhitespace(p).toLowerCase());
  const requirements = data.requirements.filter((r) => inWords(r.source_phrase));
  const dropped = data.requirements.filter((r) => !inWords(r.source_phrase));
  for (const r of dropped) corrections.push(`dropped a requirement not in the buyer's words: "${r.text}"`);
  const k = data.constraints;
  const minS = clamp(k.minSentences, 1, 10);
  const maxS = clamp(Math.max(k.maxSentences, minS), 1, 10);
  const fields = {
    completion: { minSentences: minS, maxSentences: maxS, minKeyTerms: clamp(k.minKeyTerms, 0, 10) },
    presence: { maxAgeSeconds: clamp(k.maxAgeSeconds, 30, 3600) },
    maxTicks: clamp(k.maxTicks, 1, maxTicksCap),
    rule: "",
  };
  const was = { minSentences: k.minSentences, maxSentences: k.maxSentences, minKeyTerms: k.minKeyTerms, maxAgeSeconds: k.maxAgeSeconds, maxTicks: k.maxTicks };
  const now = { ...fields.completion, ...fields.presence, maxTicks: fields.maxTicks };
  for (const key of Object.keys(was) as (keyof typeof was)[]) if (was[key] !== now[key]) corrections.push(`${key} ${was[key]} kept within bounds as ${now[key]}`);
  // Rule: always the agreed base rule first; the graph may only add sentences built from testable content requirements.
  const extra = requirements.filter((r) => r.kind === "content" && r.testability === "testable").map((r) => {
    const t = r.text.trim().replace(/[.!?]+$/, "");
    return `The summary must ${t.charAt(0).toLowerCase()}${t.slice(1)}.`.replace(/^The summary must the summary must /i, "The summary must ");
  });
  let rule = d.rule.replace(/[.\s]+$/, "") + ".";
  for (const e of extra) if ((rule + " " + e).length <= 600) rule += " " + e;
  fields.rule = rule;
  const flagged = [...data.flagged, ...dropped.map((r) => ({ text: r.text, source_phrase: r.source_phrase, testability: "not in the buyer's words" }))];
  const overall = flagged.length ? "needs_clarification" : data.overall;
  return { call, requirements, flagged, notes: data.notes, corrections, overall, fields };
}

// ───────────────────────────── D: CONTROL ─────────────────────────────

export const ControlOutput = z.object({
  remaining_budget: z.string(),
  budget_ok: z.boolean(),
  ticks_ok: z.boolean(),
  streak_ok: z.boolean(),
  seller_fail_rate: z.number(),
  policy_ok: z.boolean(),
  risk: z.enum(["low", "medium", "high"]),
  action: z.enum(["release", "pause", "block_seller"]),
  reason: z.string(),
  tightens: z.boolean(),
  steps_run: z.array(z.string()),
});
export type ControlOutput = z.infer<typeof ControlOutput>;
export type ControlAction = ControlOutput["action"];

export interface ControlPolicy { riskHighRecentFails: number; blockRecentFails: number; maxConsecutiveNonPass: number; windowMinutes: number }
export const DEFAULT_CONTROL_POLICY: ControlPolicy = { riskHighRecentFails: 3, blockRecentFails: 6, maxConsecutiveNonPass: 1, windowMinutes: 30 };
export interface SellerRecord { recentTicks: number; recentFails: number; recentUnsure: number }

const RANK: Record<ControlAction, number> = { release: 0, pause: 1, block_seller: 2 };

export function buildControlInput(v: TickVerdict, history: TickVerdict[], conditions: DeliveryConditions, spent: string, seller: SellerRecord, policy: ControlPolicy) {
  let streak = 0;
  for (const x of [...history, v].reverse()) { if (x.verdict === "pass") break; streak++; }
  const all = [...history, v];
  return {
    tick: v.tick, maxTicks: conditions.maxTicks, verdict: v.verdict, decidedBy: v.decidedBy, decidedByStep: v.graph?.decidedByStep ?? "",
    route: v.graph?.route ?? "", mismatchCount: v.graph?.mismatches.length ?? 0,
    checksFailed: Object.entries(v.checks).filter(([, c]) => c && c.ok === false).map(([k]) => k),
    pricePerTick: conditions.pricePerTick, spent, maxSpend: conditions.maxSpend,
    sessionFails: all.filter((x) => x.verdict === "fail").length, sessionUnsure: all.filter((x) => x.verdict === "unsure").length,
    sessionOverturned: all.filter((x) => x.decidedBy === "reppo" || x.decidedBy === "human").length,
    consecutiveNonPass: streak, seller, windowMinutes: policy.windowMinutes,
    policy: { riskHighRecentFails: policy.riskHighRecentFails, blockRecentFails: policy.blockRecentFails, maxConsecutiveNonPass: policy.maxConsecutiveNonPass },
  };
}

/**
 * Asks Control and applies its advice the only way allowed: tighten, never loosen.
 * Code's own floor: fail/unsure -> pause. block_seller is applied only when code's own
 * count of the seller's recent failures meets the policy. A graph error leaves code's decision.
 */
export async function adviseControl(input: ReturnType<typeof buildControlInput>, deps: GraphDeps2): Promise<NonNullable<TickVerdict["control"]> & { call: Omit<GraphCall<ControlOutput>, "data"> }> {
  const c = await callGraph(deps, input, ControlOutput);
  const { data, ...call } = c;
  const floor: ControlAction = input.verdict === "pass" ? "release" : "pause";
  let applied: ControlAction = floor;
  let reason = data?.reason ?? `Control graph gave no answer (${c.error}); buyer code's decision stands.`;
  if (data) {
    let rec = data.action;
    if (rec === "block_seller" && !(input.verdict === "fail" && input.seller.recentFails >= input.policy.blockRecentFails)) {
      rec = "pause";
      reason += " (Code applied pause: block_seller needs a failed tick and the seller's recent failures at the block threshold.)";
    }
    applied = RANK[rec] > RANK[floor] ? rec : floor;
    if (RANK[data.action] < RANK[floor]) reason += " (Ignored: Control cannot loosen buyer code's decision.)";
  }
  return { graphId: deps.graphId, runId: c.runId, recommended: data?.action ?? null, applied, risk: data?.risk ?? null, reason, latencyMs: c.latencyMs, call };
}

// ───────────────────────────── E: WATCH ─────────────────────────────

export const WatchOutput = z.object({
  tick_p50_ms: z.number(),
  tick_p95_ms: z.number(),
  fail_rate: z.number(),
  graph_error_rate: z.number(),
  spend_ok: z.boolean(),
  status: z.enum(["ok", "degraded", "down"]),
  breaches: z.array(z.string()),
  alerts: z.array(z.string()),
  summary: z.string(),
  steps_run: z.array(z.string()),
});
export type WatchOutput = z.infer<typeof WatchOutput>;

export interface WatchSnapshot {
  takenAt: string;
  seller: { healthOk: boolean; healthLatencyMs: number; network: string; asset: string; pricePerTick: string };
  windowMinutes: number;
  sessions: { started: number; done: number; paused: number; review: number; error: number };
  ticks: { paid: number; pass: number; fail: number; unsure: number; latenciesMs: number[] };
  spend: { spent: string; cap: string };
  graphs: { runs: number; errors: number; lastError: string };
  sla: { maxHealthLatencyMs: number; maxTickP95Ms: number; maxFailRate: number };
}

/** Code's own status from the same snapshot; shown next to Watch's, and wins if they differ. */
export function codeWatchStatus(s: WatchSnapshot): { status: WatchOutput["status"]; breaches: string[] } {
  const lat = [...s.ticks.latenciesMs].sort((a, b) => a - b);
  const p95 = lat.length ? lat[Math.max(0, Math.ceil(0.95 * lat.length) - 1)]! : 0;
  const failRate = s.ticks.paid ? (s.ticks.fail + s.ticks.unsure) / s.ticks.paid : 0;
  const breaches: string[] = [];
  if (!s.seller.healthOk) breaches.push("seller_down");
  if (s.seller.healthLatencyMs > s.sla.maxHealthLatencyMs) breaches.push("slow_health");
  if (p95 > s.sla.maxTickP95Ms) breaches.push("slow_ticks");
  if (failRate > s.sla.maxFailRate) breaches.push("high_fail_rate");
  if (s.graphs.runs && s.graphs.errors / s.graphs.runs > 0.2) breaches.push("graph_errors");
  if (Number(s.spend.spent) > Number(s.spend.cap)) breaches.push("over_spend");
  return { status: !s.seller.healthOk ? "down" : breaches.length ? "degraded" : "ok", breaches };
}

export async function runWatch(snapshot: WatchSnapshot, deps: GraphDeps2) {
  const c = await callGraph(deps, snapshot, WatchOutput);
  const code = codeWatchStatus(snapshot);
  const agrees = c.data ? c.data.status === code.status : null;
  return { ...c, code, agrees, status: code.status };
}

// ───────────────────────────── F: LEARN ─────────────────────────────

export const LearnOutput = z.object({
  step_stats: z.array(z.object({ step: z.string(), total: z.number(), flagged: z.number(), overturned: z.number(), overturn_rate: z.number() })),
  overturned_ids: z.array(z.string()),
  finding: z.enum(["check_bug", "seller_pattern", "none"]),
  focus_step: z.string(),
  proposals: z.array(z.object({ title: z.string(), problem: z.string(), evidence_ids: z.array(z.string()), example_claim: z.string(), change: z.string() })),
  steps_run: z.array(z.string()),
});
export type LearnOutput = z.infer<typeof LearnOutput>;

export interface LearnRecord {
  id: string; section: string; finalVerdict: "pass" | "fail" | "unsure"; firstVerdict: "pass" | "fail" | "unsure"; decidedByStep: string;
  overturnedBy: string; reason: string; output: string; sourceText: string; mismatches: { claim: string; source_sentence: string }[];
}

/** Code's own aggregate and finding from the same records, using the rules in learn.prompt.md. */
export function codeLearnFinding(records: LearnRecord[], minEvidence: number) {
  const by = new Map<string, { step: string; total: number; flagged: number; overturned: number; failedKept: number }>();
  for (const r of records) {
    const s = by.get(r.decidedByStep) ?? { step: r.decidedByStep, total: 0, flagged: 0, overturned: 0, failedKept: 0 };
    s.total++;
    if (r.firstVerdict !== "pass") s.flagged++;
    if (r.overturnedBy) s.overturned++;
    if (r.finalVerdict === "fail") s.failedKept++;
    by.set(r.decidedByStep, s);
  }
  const stats = [...by.values()];
  const bug = stats.filter((s) => s.overturned >= minEvidence && s.flagged && s.overturned / s.flagged >= 0.5).sort((a, b) => b.overturned - a.overturned)[0];
  if (bug) return { finding: "check_bug" as const, focus_step: bug.step, stats };
  const pat = stats.filter((s) => s.failedKept >= minEvidence && s.overturned === 0).sort((a, b) => b.failedKept - a.failedKept)[0];
  if (pat) return { finding: "seller_pattern" as const, focus_step: pat.step, stats };
  return { finding: "none" as const, focus_step: "", stats };
}

/** Runs Learn; code drops any proposal that cites records that do not exist or an example not found in them. Never applied automatically. */
export async function runLearn(records: LearnRecord[], minEvidence: number, deps: GraphDeps2) {
  const c = await callGraph(deps, { records, minEvidence }, LearnOutput);
  const ids = new Map(records.map((r) => [r.id, r]));
  const dropped: string[] = [];
  const proposals = (c.data?.proposals ?? []).filter((p) => {
    const ev = p.evidence_ids.filter((id) => ids.has(id));
    const exampleOk = ev.some((id) => normalizeWhitespace(ids.get(id)!.output).includes(normalizeWhitespace(p.example_claim)));
    if (ev.length < minEvidence || ev.length !== p.evidence_ids.length || !exampleOk) { dropped.push(`"${p.title}": evidence not found in the records`); return false; }
    return true;
  });
  const code = codeLearnFinding(records, minEvidence);
  const agrees = c.data ? c.data.finding === code.finding && c.data.focus_step === code.focus_step : null;
  return { ...c, proposals, dropped, code, agrees };
}
