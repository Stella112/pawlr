import { describe, expect, it } from "vitest";
import { sha256Hex, type DeliveryConditions, type TickEvidence, type TickVerdict } from "@pawlr/protocol";
import { buildDisputeInput, buildResolveInput, deliveryReceipt, resolveCase, runDispute, type GraphRaw, type ReppoClient, type ResolveOutput } from "../src/index.js";

/**
 * Resolve graph tests. Graph answers here are SYNTHETIC (written by hand in the output
 * schema's shape) until a real Resolve run is captured; each test says what it checks.
 */

const SECTION = "Customers return physical items by post within 30 days of delivery. Returned items must be unused and in their original packaging.";
const OUTPUT = "Customers can return physical items by post within 60 days of delivery. Returned items must be unused.";
const conditions: DeliveryConditions = {
  version: "pawlr/1", sessionId: "resolve-test-1", task: "Summarise each section of the supplied document",
  seller: { payTo: "0x" + "1".repeat(40), endpoint: "https://seller.example/tick" }, network: "eip155:2368",
  asset: "0x00896b48a72646391502c034d7147ab13414c966", pricePerTick: "0.001", maxTicks: 5, maxSpend: "0.005",
  presence: { maxAgeSeconds: 300 }, completion: { minSentences: 1, maxSentences: 3, minKeyTerms: 3 },
  relevance: { rule: "Only the summary." }, document: { sections: [{ name: "Returns", sourceHash: sha256Hex(SECTION) }] },
};
const conditionsHash = "c".repeat(64);
const evidence: TickEvidence = { sessionId: conditions.sessionId, tick: 3, timestamp: "2026-12-15T00:00:00.000Z", sectionName: "Returns", sourceHash: sha256Hex(SECTION), outputHash: sha256Hex(OUTPUT), conditionsHash, output: OUTPUT };
const verdict = (tick: number, v: TickVerdict["verdict"]): TickVerdict => ({
  sessionId: conditions.sessionId, tick, verdict: v, decidedBy: "graph", quote: v === "fail" ? "Customers return physical items by post within 30 days of delivery." : null, reason: "r",
  checks: { presence: { ok: true, detail: "" }, integrity: { ok: true, detail: "" }, completion: { ok: true, detail: "" }, guard: { ok: null, detail: "" } },
  payment: { txHash: `0x${tick}`, amount: "0.001", network: "eip155:2368" }, cost: {}, promptVersion: "graph:prove-v1", latencyMs: 1, createdAt: "",
  graph: { graphId: "gr_p", runId: `run-${tick}`, route: "deep", stepsRun: ["integrity_gate"], decidedByStep: v === "fail" ? "numeric_check" : "reconcile", latencyMs: 1, mismatches: [] },
});
const verdicts = [verdict(1, "pass"), verdict(2, "pass"), verdict(3, "fail")];
const caseInput = { conditions, conditionsHash, tick: 3, verdicts, sectionText: SECTION, evidence, sellerAdded: [{ note: "We used an older policy." }], expectedAmount: (t: number[]) => (t.length * 0.001).toFixed(3) };

const good: ResolveOutput = {
  receipt_ok: true, receipt_detail: "receipt matches", disputed_ticks: [3], evidence_ok: true, evidence_detail: "hashes match", seller_evidence_present: true,
  dispute_class: "factual_error", path: "send_to_reviewer",
  case_items: [{ claim: "within 60 days of delivery", source_quote: "Customers return physical items by post within 30 days of delivery.", seller_evidence: "We used an older policy.", finding: "60 is not 30." }],
  case_summary: "The summary doubled the return window.", refund_claim_text: "Please refund tick 3.", amount_owed: "0.001", paid_disputed_total: "0.001", amount_check_ok: true,
  reviewer_input: "User prompt: ... Dispute class: factual_error.", steps_run: ["receipt_check", "evidence_intake", "dispute_class", "case_builder", "amount_check", "reviewer_case"],
};
const reply = (answer: unknown, extra: Partial<GraphRaw> = {}): GraphRaw => ({ status: 200, runId: "resolve-run", latencyMs: 4000, body: { status: "completed", output_text: JSON.stringify(answer), usage: { input_tokens: 10, output_tokens: 5 } }, ...extra });

describe("Resolve graph", () => {
  it("builds the input from the receipt: paid ticks, Prove's step and the seller's notes", () => {
    const i = buildResolveInput(caseInput);
    expect(i.paidTicks.map((t) => t.tick)).toEqual([1, 2, 3]);
    expect(i.proveStep).toBe("numeric_check");
    expect(i.sellerEvidence).toEqual(["We used an older policy."]);
    expect(i.outputHashComputed).toBe(sha256Hex(OUTPUT));
  });

  it("SYNTHETIC answer: a clean case is kept, with its run ID and reviewer text", async () => {
    const r = await resolveCase(caseInput, { transport: async () => reply(good), graphId: "gr_r" });
    expect(r.ok).toBe(true);
    expect(r.runId).toBe("resolve-run");
    expect(r.dispute_class).toBe("factual_error");
    expect(r.corrections).toEqual([]);
    expect(r.reviewerInput).toContain("Dispute class");
  });

  it("code wins on the amount and the disputed ticks; quotes not in the section are dropped", async () => {
    const bad = { ...good, disputed_ticks: [2, 3], amount_owed: "0.002", case_items: [{ ...good.case_items[0]!, source_quote: "Returns are free forever." }] };
    const r = await resolveCase(caseInput, { transport: async () => reply(bad), graphId: "gr_r" });
    expect(r.disputedTicks).toEqual([3]);
    expect(r.amountOwed).toBe("0.001");
    expect(r.caseItems[0]!.source_quote).toBe("");
    expect(r.corrections.length).toBe(3);
  });

  it.each([
    ["HTTP 502", { status: 502, body: { error: { message: "Run failed" } }, runId: "x", latencyMs: 1 } as GraphRaw],
    ["timeout", { status: null, body: null, runId: null, latencyMs: 1, error: "timeout" } as GraphRaw],
    ["schema mismatch", reply({ dispute_class: "factual_error" })],
  ])("a graph error (%s) falls back to the standard Reppo case, never blocking the dispute", async (_n, raw) => {
    const r = await resolveCase(caseInput, { transport: async () => raw, graphId: "gr_r" });
    expect(r.ok).toBe(false);
    expect(r.amountOwed).toBe("0.001");
    expect(r.reviewerInput).toBe(buildDisputeInput({ conditions, sectionText: SECTION, evidence, sellerAdded: caseInput.sellerAdded, pawlrVerdict: verdicts[2] }));
  });

  it("the Resolve graph's reviewer text is what Reppo receives", async () => {
    const sent: string[] = [];
    const client: ReppoClient = {
      submit: async (input) => (sent.push(input), { id: "e1", status: "COMPLETED", result: { route: "block", score: 20, decision: "reject", confidence: "high", reason: "wrong number" } } as any),
      get: async () => { throw new Error("not polled"); },
    };
    const o = await runDispute({ conditions, sectionText: SECTION, evidence, reviewerInput: good.reviewer_input }, client);
    expect(sent[0]).toBe(good.reviewer_input);
    expect(o.verdict).toBe("fail");
  });

  it("the proof-of-delivery receipt records hashes, graph run IDs and the decision, and says it is not signed", async () => {
    const r = await resolveCase(caseInput, { transport: async () => reply(good), graphId: "gr_r" });
    const rec = deliveryReceipt({ conditions, conditionsHash, evidence, verdict: verdicts[2]!, resolve: r, reviewer: { evalId: "e1", route: "block", verdict: "fail" } });
    expect(rec.signed).toBe(false);
    expect(rec.evidence.outputHashRecomputed).toBe(evidence.outputHash);
    expect(rec.graphRuns.prove?.runId).toBe("run-3");
    expect(rec.graphRuns.resolve?.runId).toBe("resolve-run");
    expect(rec.payment.txHash).toBe("0x3");
    expect(rec.decision.verdict).toBe("fail");
  });
});
