import { z } from "zod";
import { sha256Hex, type Check, type TickVerdict } from "@pawlr/protocol";
import { completionCheck, integrityCheck, presenceCheck } from "./checks.js";
import { keyTerms, normalizeWhitespace } from "./text.js";
import type { CostEntry, VerifyInput } from "./verify.js";

/**
 * Graph A, PROVE, run on OpenServ Graph Sharding (docs/integration-notes.md §6).
 *
 * The graph is created in the console from packages/verifier/graphs/prove.prompt.md
 * and called like a model: POST /v1/responses, `model` = the graph's gr_ id, the run
 * input as JSON in `instructions`. The run ID comes back in `x-openserv-request-id`.
 *
 * Safety rules (GRAPH-SHARDING.md §4):
 * - The graph never decides payment. It returns a verdict; buyer code applies it.
 * - Any graph error, timeout, refusal, paused tool call or unparseable output is `unsure`.
 * - Buyer code re-runs the deterministic code checks. A failed code check always wins,
 *   and if the graph's code steps disagree with buyer code the verdict is `unsure`.
 * - A `pass` needs a quote that appears word for word in the buyer's section text.
 */

export const GRAPH_RESPONSES_URL = "https://inference-api.openserv.ai/v1/responses";
export const GRAPH_TIMEOUT_MS = 90_000;
export const GRAPH_MAX_OUTPUT_TOKENS = 2000;

export interface GraphRaw {
  status: number | null;
  body: unknown;
  runId: string | null;
  latencyMs: number;
  error?: string;
}
export type GraphTransport = (body: Record<string, unknown>) => Promise<GraphRaw>;

export function graphTransport(apiKey: string, url = GRAPH_RESPONSES_URL, fetchImpl: typeof fetch = fetch, timeoutMs = GRAPH_TIMEOUT_MS): GraphTransport {
  return async (body) => {
    const t0 = Date.now();
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: ac.signal,
      });
      const text = await res.text();
      let json: unknown = text;
      try { json = JSON.parse(text); } catch { /* keep text */ }
      return { status: res.status, body: json, runId: res.headers.get("x-openserv-request-id"), latencyMs: Date.now() - t0 };
    } catch (err) {
      return { status: null, body: null, runId: null, latencyMs: Date.now() - t0, error: ac.signal.aborted ? `timeout after ${timeoutMs} ms` : String(err) };
    } finally {
      clearTimeout(timer);
    }
  };
}

const StepName = z.enum(["integrity_gate", "completion_check", "injection_screen", "numeric_check", "claim_verification", "relevance_ruling", "reconcile"]);
export const ProveOutput = z.object({
  verdict: z.enum(["pass", "fail", "unsure"]),
  decided_by: StepName,
  quote: z.string(),
  reason: z.string(),
  route: z.enum(["standard", "deep", "none"]),
  steps_run: z.array(z.string()),
  checks: z.object({
    integrity_ok: z.boolean(),
    integrity_detail: z.string(),
    completion_ok: z.boolean(),
    completion_detail: z.string(),
    injection_found: z.boolean(),
    injection_quote: z.string(),
    numeric_ok: z.boolean(),
    relevance_verdict: z.enum(["pass", "fail", "unsure", "skipped"]),
    relevance_quote: z.string(),
  }),
  numeric_mismatches: z.array(z.object({ claim: z.string(), source_sentence: z.string() })),
  claims: z.array(z.object({ text: z.string(), number: z.string(), unit: z.string(), direction: z.string(), entity: z.string() })),
  claim_results: z.array(z.object({ claim: z.string(), status: z.enum(["supported", "contradicted", "not_found"]), source_quote: z.string() })),
});
export type ProveOutput = z.infer<typeof ProveOutput>;

/** The graph's input, as the input schema in packages/verifier/graphs/prove.input.schema.json. */
export function buildProveInput(input: VerifyInput, nowMs: number, spentSoFar = "0") {
  const { conditions, expected, evidence: ev } = input;
  const sectionText = input.sectionTexts[ev.sectionName] ?? "";
  const agreed = conditions.document.sections.find((s) => s.name === ev.sectionName);
  return {
    sessionId: ev.sessionId,
    tick: ev.tick,
    expectedTick: expected.lastTick + 1,
    conditionsHash: ev.conditionsHash,
    agreedConditionsHash: expected.conditionsHash,
    timestamp: ev.timestamp,
    now: new Date(nowMs).toISOString(),
    maxAgeSeconds: conditions.presence.maxAgeSeconds,
    sectionName: ev.sectionName,
    agreedSourceHash: agreed?.sourceHash ?? "",
    evidenceSourceHash: ev.sourceHash,
    outputHashClaimed: ev.outputHash,
    outputHashComputed: sha256Hex(ev.output),
    sectionText,
    output: ev.output,
    rule: conditions.relevance.rule,
    minSentences: conditions.completion.minSentences,
    maxSentences: conditions.completion.maxSentences,
    minKeyTerms: conditions.completion.minKeyTerms,
    keyTerms: keyTerms(sectionText),
    tickPrice: input.payment.amount,
    spentSoFar,
    maxSpend: conditions.maxSpend,
  };
}

/** Pull the answer text out of a Responses-API body. Returns null for a paused tool call or no text. */
export function answerText(body: unknown): { text: string | null; status: string | null; toolCall: boolean } {
  if (!body || typeof body !== "object") return { text: null, status: null, toolCall: false };
  const b = body as { status?: string; output_text?: unknown; output?: { type?: string; content?: { text?: string }[] }[] };
  const toolCall = Array.isArray(b.output) && b.output.some((o) => o?.type === "function_call");
  if (typeof b.output_text === "string" && b.output_text) return { text: b.output_text, status: b.status ?? null, toolCall };
  const joined = Array.isArray(b.output) ? b.output.flatMap((o) => o?.content ?? []).map((c) => c?.text ?? "").join("") : "";
  return { text: joined || null, status: b.status ?? null, toolCall };
}

function verbatim(quote: string, sectionText: string): boolean {
  const q = normalizeWhitespace(quote);
  return q.length > 0 && normalizeWhitespace(sectionText).includes(q);
}

export interface GraphDeps {
  transport: GraphTransport;
  graphId: string;
  maxOutputTokens?: number;
  now?: () => number;
  onCost?: (entry: CostEntry) => void;
  /** Running total already paid in this session, for the graph's risk routing. */
  spentSoFar?: () => string;
}

const NOT_RUN: Check = { ok: null, detail: "not run" };
/** Steps every Prove run must report (integrity failures may stop early; see graphVerifyTick). */
export const REQUIRED_STEPS = ["integrity_gate", "completion_check", "injection_screen", "numeric_check", "reconcile"];

export async function graphVerifyTick(input: VerifyInput, deps: GraphDeps): Promise<TickVerdict> {
  const now = deps.now ?? Date.now;
  const started = now();
  const { conditions, evidence: ev } = input;
  const cost: TickVerdict["cost"] = {};
  const checks: TickVerdict["checks"] = { presence: NOT_RUN, integrity: NOT_RUN, completion: NOT_RUN, guard: NOT_RUN };
  let graph: NonNullable<TickVerdict["graph"]> = { graphId: deps.graphId, runId: null, route: null, stepsRun: [], decidedByStep: null, latencyMs: 0, mismatches: [] };

  const done = (verdict: TickVerdict["verdict"], decidedBy: TickVerdict["decidedBy"], reason: string, quote: string | null): TickVerdict => ({
    sessionId: ev.sessionId,
    tick: ev.tick,
    verdict,
    decidedBy,
    checks,
    quote,
    reason,
    payment: input.payment,
    cost,
    promptVersion: "graph:prove-v1",
    latencyMs: now() - started,
    createdAt: new Date(now()).toISOString(),
    graph,
  });

  // Buyer-side code checks (deterministic, no model). They run whatever the graph says.
  const nowMs = now();
  checks.presence = presenceCheck(ev, input.expected, conditions, nowMs);
  checks.integrity = integrityCheck(ev, conditions);
  const sectionText = input.sectionTexts[ev.sectionName];
  if (sectionText === undefined) return done("unsure", "code", `Buyer has no text for section "${ev.sectionName}"`, null);
  checks.completion = completionCheck(ev, sectionText, conditions);
  const codeOk = !!(checks.presence.ok && checks.integrity.ok && checks.completion.ok);

  const raw = await deps.transport({
    model: deps.graphId,
    instructions: JSON.stringify(buildProveInput(input, nowMs, deps.spentSoFar?.() ?? "0")),
    max_output_tokens: deps.maxOutputTokens ?? GRAPH_MAX_OUTPUT_TOKENS,
  });
  graph = { ...graph, runId: raw.runId, latencyMs: raw.latencyMs };
  const usage = (raw.body as { usage?: { input_tokens?: number; output_tokens?: number } } | null)?.usage;
  if (usage) cost.graphTokens = (usage.input_tokens ?? 0) + (usage.output_tokens ?? 0);
  deps.onCost?.({
    at: new Date(now()).toISOString(),
    provider: "graph",
    purpose: "ruling",
    model: deps.graphId,
    latencyMs: raw.latencyMs,
    promptTokens: usage?.input_tokens,
    completionTokens: usage?.output_tokens,
    usd: null, // the Responses body has no cost field; per-run cost is in the console's Runs panel
    status: raw.status,
    requestId: raw.runId ?? undefined,
  });

  // Code failures win, with or without the graph.
  const codeFail = (graphNote: string) => {
    const first = !checks.presence.ok ? `Presence: ${checks.presence.detail}` : !checks.integrity.ok ? `Integrity: ${checks.integrity.detail}` : `Completion: ${checks.completion.detail}`;
    return done("fail", "code", `${first}${graphNote}`, null);
  };

  // Anything other than a completed, schema-valid answer is unsure (or a code fail).
  const errorOut = (why: string): TickVerdict => {
    checks.graph = { ok: null, detail: why };
    return codeOk ? done("unsure", "graph", `Prove graph gave no usable verdict (${why}); held for review`, null) : codeFail(` (graph: ${why})`);
  };
  if (raw.error) return errorOut(raw.error);
  if (raw.status !== 200) {
    const msg = (raw.body as { error?: { message?: string } } | null)?.error?.message;
    return errorOut(`HTTP ${raw.status}${msg ? `: ${msg}` : ""}`);
  }
  const ans = answerText(raw.body);
  if (ans.toolCall) return errorOut("the run paused for a tool call; Prove declares no tools");
  if (ans.status && ans.status !== "completed") return errorOut(`run status ${ans.status}`);
  if (!ans.text) return errorOut("empty answer");
  let parsed: ProveOutput;
  try {
    const r = ProveOutput.safeParse(JSON.parse(ans.text));
    if (!r.success) return errorOut(`answer does not match the output schema: ${r.error.issues[0]?.path.join(".")} ${r.error.issues[0]?.message}`);
    parsed = r.data;
  } catch {
    return errorOut("answer is not JSON");
  }

  const g = parsed;
  graph = { ...graph, route: g.route, stepsRun: g.steps_run, decidedByStep: g.decided_by, mismatches: g.numeric_mismatches };
  checks.screen = { ok: !g.checks.injection_found, detail: g.checks.injection_found ? `graph injection_screen flagged: "${g.checks.injection_quote}"` : "graph injection_screen: nothing flagged" };
  checks.relevance = { ok: g.checks.relevance_verdict === "pass" ? true : g.checks.relevance_verdict === "fail" ? false : null, detail: `graph relevance_ruling said ${g.checks.relevance_verdict}` };
  checks.numeric = {
    ok: g.checks.numeric_ok,
    detail: g.checks.numeric_ok ? "graph numeric_check: every number and direction matches the source" : `graph numeric_check: ${g.numeric_mismatches.map((m) => `"${m.claim}" vs "${m.source_sentence}"`).join("; ")}`,
  };
  const contradicted = g.claim_results.filter((c) => c.status === "contradicted");
  const notFound = g.claim_results.filter((c) => c.status === "not_found");
  if (g.claim_results.length) {
    checks.claims = { ok: contradicted.length === 0 && notFound.length === 0 ? true : contradicted.length ? false : null, detail: `graph claim_verification: ${g.claim_results.length - contradicted.length - notFound.length} supported, ${contradicted.length} contradicted, ${notFound.length} not found` };
  }

  // Reconcile in buyer code. Never by majority vote.
  if (!codeOk) {
    checks.graph = { ok: true, detail: `graph said ${g.verdict} (${g.decided_by}); buyer code checks failed and win` };
    return codeFail(g.checks.integrity_ok && g.checks.completion_ok ? " (graph's code steps disagreed; buyer code wins)" : "");
  }
  if (!g.checks.integrity_ok || !g.checks.completion_ok) {
    checks.graph = { ok: false, detail: `graph's code steps failed (${g.checks.integrity_detail}; ${g.checks.completion_detail}) but buyer code passed` };
    return done("unsure", "graph", "Prove graph's code steps disagree with buyer code; held for review", null);
  }
  // Risk routing may choose how deep to verify, never skip a required step.
  const missing = REQUIRED_STEPS.filter((s) => !g.steps_run.includes(s));
  if (missing.length) {
    checks.graph = { ok: false, detail: `graph run skipped required step(s): ${missing.join(", ")}` };
    return done("unsure", "graph", `Prove graph skipped ${missing.join(", ")}; held for review`, null);
  }
  checks.graph = { ok: true, detail: `run ${raw.runId ?? "?"}, route ${g.route}, ${g.steps_run.length} steps, decided by ${g.decided_by}` };

  if (g.verdict === "fail") {
    if (g.decided_by === "injection_screen") return done("fail", "graph", `Injection screen: ${g.reason}`, null);
    const quote = g.decided_by === "numeric_check" ? (g.numeric_mismatches[0]?.source_sentence ?? g.quote) : g.quote;
    if (!verbatim(quote, sectionText)) {
      checks.quote = { ok: false, detail: "graph's fail quote is not word for word in the section" };
      return done("unsure", "graph", `Prove graph said fail (${g.decided_by}) but its quote is not in the section; held for review`, null);
    }
    checks.quote = { ok: true, detail: "quote found in section text" };
    return done("fail", "graph", `${g.decided_by}: ${g.reason}`, quote);
  }
  if (g.verdict === "pass") {
    // Defence in depth: a pass is refused if any step the graph itself reported says otherwise.
    if (g.checks.injection_found || !g.checks.numeric_ok || g.checks.relevance_verdict !== "pass" || contradicted.length || notFound.length) {
      return done("unsure", "graph", "Prove graph said pass but one of its own steps disagrees; held for review", null);
    }
    if (!verbatim(g.quote, sectionText)) {
      checks.quote = { ok: false, detail: "graph's pass quote is not word for word in the section" };
      return done("unsure", "graph", "Prove graph said pass without a valid quote; held for review", null);
    }
    checks.quote = { ok: true, detail: "quote found in section text" };
    return done("pass", "graph", g.reason, g.quote);
  }
  return done("unsure", "graph", `Prove graph unsure: ${g.reason}`, null);
}

/** PAWLR_VERIFIER=graph|local (default local). graph needs PAWLR_PROVE_GRAPH_ID and SERV_API_KEY. */
export function graphFromEnv(env: Record<string, string | undefined>): GraphDeps | undefined {
  const which = (env.PAWLR_VERIFIER ?? "local").trim() || "local";
  if (which === "local") return undefined;
  if (which !== "graph") throw new Error(`PAWLR_VERIFIER must be graph or local, not "${which}"`);
  const graphId = env.PAWLR_PROVE_GRAPH_ID?.trim();
  const key = env.SERV_API_KEY?.trim();
  if (!graphId?.startsWith("gr_")) throw new Error("PAWLR_VERIFIER=graph needs PAWLR_PROVE_GRAPH_ID=gr_...");
  if (!key) throw new Error("PAWLR_VERIFIER=graph needs SERV_API_KEY");
  return { transport: graphTransport(key), graphId, maxOutputTokens: Number(env.GRAPH_MAX_OUTPUT_TOKENS) || GRAPH_MAX_OUTPUT_TOKENS };
}
