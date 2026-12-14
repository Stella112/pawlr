import { z } from "zod";
import { sha256Hex, type DeliveryConditions, type TickEvidence, type TickVerdict } from "@pawlr/protocol";
import { answerText, type GraphTransport } from "./graph.js";
import { normalizeWhitespace } from "./text.js";
import { buildDisputeInput } from "./reppo.js";

/**
 * Graph B, RESOLVE, on OpenServ Graph Sharding. Created in the console from
 * packages/verifier/graphs/resolve.prompt.md and called like Prove.
 *
 * Handoff: a tick that Prove failed or held is turned into a dispute case. The graph
 * checks the receipt and the seller's counter-evidence, classifies the dispute (Jev),
 * builds the case (an agent), recomputes the amount owed and prepares the reviewer text
 * (scripts). Buyer code then:
 * - recomputes the amount from the agreed price; code wins on any mismatch,
 * - drops case quotes that are not word for word in the section,
 * - sends the case to Reppo through the existing client (graph script steps have no network).
 * A graph error never blocks a dispute: the case falls back to the original Reppo input.
 * Refunds stay requests; nothing here moves money.
 */

export const ResolveOutput = z.object({
  receipt_ok: z.boolean(),
  receipt_detail: z.string(),
  disputed_ticks: z.array(z.number().int()),
  evidence_ok: z.boolean(),
  evidence_detail: z.string(),
  seller_evidence_present: z.boolean(),
  dispute_class: z.enum(["delivery_failure", "factual_error", "ambiguous_evidence", "seller_added_evidence"]),
  path: z.enum(["send_to_reviewer", "human_review"]),
  case_items: z.array(z.object({ claim: z.string(), source_quote: z.string(), seller_evidence: z.string(), finding: z.string() })),
  case_summary: z.string(),
  refund_claim_text: z.string(),
  amount_owed: z.string(),
  paid_disputed_total: z.string(),
  amount_check_ok: z.boolean(),
  reviewer_input: z.string(),
  steps_run: z.array(z.string()),
});
export type ResolveOutput = z.infer<typeof ResolveOutput>;

export interface ResolveCaseInput {
  conditions: DeliveryConditions;
  conditionsHash: string;
  tick: number;
  /** Every paid tick's verdict so far (the session receipt). */
  verdicts: TickVerdict[];
  sectionText: string;
  evidence: TickEvidence;
  sellerAdded?: { note: string }[];
  /** Amount owed for the disputed ticks, computed by buyer code (recover.ts amountFor). */
  expectedAmount: (ticks: number[]) => string;
}

export interface ResolveResult {
  ok: boolean;
  graphId: string;
  runId: string | null;
  latencyMs: number;
  tokens: number | null;
  error?: string;
  dispute_class?: ResolveOutput["dispute_class"];
  path?: ResolveOutput["path"];
  disputedTicks: number[];
  amountOwed: string;
  /** What code corrected after the graph (amount, quotes). */
  corrections: string[];
  caseItems: ResolveOutput["case_items"];
  caseSummary: string;
  refundClaimText: string;
  receiptCheck: string;
  evidenceCheck: string;
  stepsRun: string[];
  /** The text sent to the reviewer. Falls back to buildDisputeInput when the graph gave none. */
  reviewerInput: string;
}

export function buildResolveInput(c: ResolveCaseInput) {
  const v = c.verdicts.find((x) => x.tick === c.tick);
  const agreed = c.conditions.document.sections.find((s) => s.name === c.evidence.sectionName);
  return {
    sessionId: c.conditions.sessionId,
    conditionsHash: c.evidence.conditionsHash,
    agreedConditionsHash: c.conditionsHash,
    task: c.conditions.task,
    rule: c.conditions.relevance.rule,
    minSentences: c.conditions.completion.minSentences,
    maxSentences: c.conditions.completion.maxSentences,
    pricePerTick: c.conditions.pricePerTick,
    tick: c.tick,
    paidTicks: c.verdicts.filter((x) => x.payment.txHash).map((x) => ({ tick: x.tick, verdict: x.verdict, txHash: x.payment.txHash ?? "", amount: x.payment.amount })),
    sectionName: c.evidence.sectionName,
    sectionText: c.sectionText,
    output: c.evidence.output,
    agreedSourceHash: agreed?.sourceHash ?? "",
    evidenceSourceHash: c.evidence.sourceHash,
    outputHashClaimed: c.evidence.outputHash,
    outputHashComputed: sha256Hex(c.evidence.output),
    proveVerdict: v?.verdict ?? "unsure",
    proveReason: v?.reason ?? "",
    proveQuote: v?.quote ?? "",
    proveStep: v?.graph?.decidedByStep ?? v?.decidedBy ?? "",
    proveMismatches: v?.graph?.mismatches ?? [],
    sellerEvidence: (c.sellerAdded ?? []).map((a) => a.note),
  };
}

export async function resolveCase(c: ResolveCaseInput, deps: { transport: GraphTransport; graphId: string; maxOutputTokens?: number }): Promise<ResolveResult> {
  const fallbackTicks = c.verdicts.filter((x) => x.payment.txHash && x.verdict !== "pass").map((x) => x.tick);
  const fallback = (error: string, runId: string | null, latencyMs: number): ResolveResult => ({
    ok: false, graphId: deps.graphId, runId, latencyMs, tokens: null, error,
    disputedTicks: fallbackTicks, amountOwed: c.expectedAmount(fallbackTicks), corrections: [], caseItems: [], caseSummary: "", refundClaimText: "",
    receiptCheck: "not run", evidenceCheck: "not run", stepsRun: [],
    reviewerInput: buildDisputeInput({ conditions: c.conditions, sectionText: c.sectionText, evidence: c.evidence, sellerAdded: c.sellerAdded, pawlrVerdict: c.verdicts.find((x) => x.tick === c.tick) }),
  });

  const raw = await deps.transport({ model: deps.graphId, instructions: JSON.stringify(buildResolveInput(c)), max_output_tokens: deps.maxOutputTokens ?? 3000 });
  if (raw.error) return fallback(raw.error, raw.runId, raw.latencyMs);
  if (raw.status !== 200) return fallback(`HTTP ${raw.status}: ${(raw.body as any)?.error?.message ?? ""}`.trim(), raw.runId, raw.latencyMs);
  const ans = answerText(raw.body);
  if (ans.toolCall || !ans.text || (ans.status && ans.status !== "completed")) return fallback("no usable answer", raw.runId, raw.latencyMs);
  let g: ResolveOutput;
  try {
    const r = ResolveOutput.safeParse(JSON.parse(ans.text));
    if (!r.success) return fallback(`answer does not match the output schema: ${r.error.issues[0]?.path.join(".")}`, raw.runId, raw.latencyMs);
    g = r.data;
  } catch {
    return fallback("answer is not JSON", raw.runId, raw.latencyMs);
  }

  const corrections: string[] = [];
  // Disputed ticks: only ticks that were really paid and not passed. Code wins.
  const paidNotPassed = new Set(fallbackTicks);
  const ticks = g.disputed_ticks.filter((t) => paidNotPassed.has(t));
  if (ticks.length !== g.disputed_ticks.length || ticks.length !== fallbackTicks.length) {
    corrections.push(`disputed ticks corrected from [${g.disputed_ticks.join(", ")}] to [${fallbackTicks.join(", ")}] (paid ticks not passed, from the receipt)`);
  }
  const disputedTicks = fallbackTicks;
  const amountOwed = c.expectedAmount(disputedTicks);
  if (g.amount_owed !== amountOwed) corrections.push(`amount owed corrected from ${g.amount_owed} to ${amountOwed} (price x disputed ticks, recomputed in code)`);
  const sec = normalizeWhitespace(c.sectionText);
  const caseItems = g.case_items.map((i) => {
    if (i.source_quote && !sec.includes(normalizeWhitespace(i.source_quote))) {
      corrections.push(`dropped a case quote that is not word for word in the section: "${i.source_quote.slice(0, 80)}"`);
      return { ...i, source_quote: "" };
    }
    return i;
  });
  const usage = (raw.body as { usage?: { input_tokens?: number; output_tokens?: number } }).usage;
  return {
    ok: true,
    graphId: deps.graphId,
    runId: raw.runId,
    latencyMs: raw.latencyMs,
    tokens: usage ? (usage.input_tokens ?? 0) + (usage.output_tokens ?? 0) : null,
    dispute_class: g.dispute_class,
    path: g.path,
    disputedTicks,
    amountOwed,
    corrections,
    caseItems,
    caseSummary: g.case_summary,
    refundClaimText: g.refund_claim_text,
    receiptCheck: `${g.receipt_ok ? "ok" : "failed"}: ${g.receipt_detail}`,
    evidenceCheck: `${g.evidence_ok ? "ok" : "failed"}: ${g.evidence_detail}`,
    stepsRun: g.steps_run,
    reviewerInput: g.reviewer_input.trim()
      ? g.reviewer_input
      : buildDisputeInput({ conditions: c.conditions, sectionText: c.sectionText, evidence: c.evidence, sellerAdded: c.sellerAdded, pawlrVerdict: c.verdicts.find((x) => x.tick === c.tick) }),
  };
}

/**
 * Proof-of-delivery receipt for one tick: a portable JSON record. It is NOT signed;
 * anyone can recompute the hashes from the conditions, the section text and the output.
 */
export function deliveryReceipt(input: {
  conditions: DeliveryConditions;
  conditionsHash: string;
  evidence: TickEvidence;
  verdict: TickVerdict;
  resolve?: ResolveResult | null;
  reviewer?: { evalId: string | null; route: string | null; verdict: string } | null;
}) {
  const { evidence: ev, verdict: v } = input;
  return {
    kind: "pawlr/delivery-receipt",
    version: 1,
    signed: false,
    sessionId: ev.sessionId,
    tick: ev.tick,
    conditionsHash: input.conditionsHash,
    network: input.conditions.network,
    payment: { txHash: v.payment.txHash, amount: v.payment.amount, asset: input.conditions.asset },
    evidence: { sectionName: ev.sectionName, sourceHash: ev.sourceHash, outputHash: ev.outputHash, outputHashRecomputed: sha256Hex(ev.output), timestamp: ev.timestamp },
    graphRuns: {
      prove: v.graph ? { graphId: v.graph.graphId, runId: v.graph.runId, route: v.graph.route, stepsRun: v.graph.stepsRun, decidedByStep: v.graph.decidedByStep } : null,
      resolve: input.resolve ? { graphId: input.resolve.graphId, runId: input.resolve.runId, disputeClass: input.resolve.dispute_class ?? null, stepsRun: input.resolve.stepsRun, ok: input.resolve.ok } : null,
    },
    findings: {
      checks: Object.fromEntries(Object.entries(v.checks).filter(([, c]) => c).map(([k, c]) => [k, c!.ok])),
      quote: v.quote,
      mismatches: v.graph?.mismatches ?? [],
      caseItems: input.resolve?.caseItems ?? [],
    },
    reviewer: input.reviewer ?? null,
    decision: { verdict: v.verdict, decidedBy: v.decidedBy, reason: v.reason },
    amountOwedIfRefunded: input.resolve?.amountOwed ?? null,
    createdAt: new Date().toISOString(),
  };
}
