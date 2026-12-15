import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { adviseControl, codeWatchStatus, draftPromise, runLearn, runWatch, type GraphRaw } from "../src/index.js";

/** Fixtures are REAL runs captured by scripts/probe/graphs4.mjs; "SYNTHETIC" marks hand-made answers. */
const fx = (n: string) => JSON.parse(readFileSync(new URL(`./fixtures/graph/${n}_example.json`, import.meta.url), "utf8"));
const real = (n: string) => { const f = fx(n); return { input: JSON.parse(f.request.instructions), raw: { status: f.status, body: f.body, runId: f.runId, latencyMs: f.latencyMs } as GraphRaw }; };
const withAnswer = (n: string, patch: (a: any) => any): GraphRaw => { const { raw } = real(n); const a = patch(JSON.parse(raw.body && (raw.body as any).output_text)); return { ...raw, body: { ...(raw.body as any), output_text: JSON.stringify(a) } }; };
const deps = (raw: GraphRaw) => ({ transport: async () => raw, graphId: "gr_x" });
const err: GraphRaw = { status: 502, body: { error: { message: "Run failed" } }, runId: "e", latencyMs: 1 };

describe("Promise graph (real run)", () => {
  it("keeps requirements in the buyer's words, flags the untestable one, and code builds the fields", async () => {
    const { input, raw } = real("promise");
    const d = await draftPromise(input, deps(raw));
    expect(d.call.ok).toBe(true);
    expect(d.fields.completion).toEqual({ minSentences: 1, maxSentences: 2, minKeyTerms: 2 });
    expect(d.fields.presence.maxAgeSeconds).toBe(120);
    expect(d.fields.maxTicks).toBe(4);
    expect(d.fields.rule.startsWith(input.defaults.rule)).toBe(true);
    expect(d.fields.rule).toContain("The summary must keep the exact numbers of days and dollars.");
    expect(d.flagged.map((f) => f.source_phrase)).toContain("Make it sound friendly and professional.");
    expect(d.overall).toBe("needs_clarification");
  });

  it("SYNTHETIC: a requirement not in the buyer's words is dropped and flagged; numbers are kept within bounds", async () => {
    const { input } = real("promise");
    const raw = withAnswer("promise", (a) => ({ ...a, constraints: { ...a.constraints, maxSentences: 50, maxTicks: 99 }, requirements: [...a.requirements, { text: "Use British spelling.", source_phrase: "British spelling", kind: "content", testability: "testable" }] }));
    const d = await draftPromise(input, deps(raw));
    expect(d.fields.completion.maxSentences).toBe(10);
    expect(d.fields.maxTicks).toBe(5);
    expect(d.fields.rule).not.toContain("British");
    expect(d.flagged.some((f) => f.testability === "not in the buyer's words")).toBe(true);
  });

  it("a graph error keeps the defaults and says so", async () => {
    const { input } = real("promise");
    const d = await draftPromise(input, deps(err));
    expect(d.call.ok).toBe(false);
    expect(d.fields.rule).toBe(input.defaults.rule);
    expect(d.fields.completion.maxSentences).toBe(input.defaults.maxSentences);
  });
});

describe("Control graph (real run): tighten only", () => {
  it("a passed tick from a seller with 3 recent failures is paused", async () => {
    const { input, raw } = real("control");
    const a = await adviseControl(input, deps(raw));
    expect(a.recommended).toBe("pause");
    expect(a.applied).toBe("pause");
    expect(a.runId).toBe("89bae3ea-863d-4fee-868b-a4f56ee9f0a4");
  });

  it("SYNTHETIC: release on a failed tick is ignored; code pauses", async () => {
    const { input } = real("control");
    const a = await adviseControl({ ...input, verdict: "fail" }, deps(withAnswer("control", (x) => ({ ...x, action: "release" }))));
    expect(a.applied).toBe("pause");
    expect(a.reason).toMatch(/cannot loosen/);
  });

  it("SYNTHETIC: block_seller below code's threshold becomes pause; at the threshold it is applied", async () => {
    const { input } = real("control");
    const block = deps(withAnswer("control", (x) => ({ ...x, action: "block_seller" })));
    expect((await adviseControl({ ...input, verdict: "fail" }, block)).applied).toBe("pause");
    expect((await adviseControl({ ...input, verdict: "fail", seller: { ...input.seller, recentFails: 6 } }, block)).applied).toBe("block_seller");
  });

  it("a graph error leaves buyer code's decision: pass releases, fail pauses", async () => {
    const { input } = real("control");
    expect((await adviseControl(input, deps(err))).applied).toBe("release");
    expect((await adviseControl({ ...input, verdict: "fail" }, deps(err))).applied).toBe("pause");
  });
});

describe("Watch graph (real run)", () => {
  it("agrees with code's own status on the same snapshot", async () => {
    const { input, raw } = real("watch");
    const w = await runWatch(input, deps(raw));
    expect(w.data?.status).toBe("degraded");
    expect(w.code).toEqual({ status: "degraded", breaches: ["high_fail_rate"] });
    expect(w.agrees).toBe(true);
  });
  it("code's status stands when the graph fails", async () => {
    const { input } = real("watch");
    const w = await runWatch(input, deps(err));
    expect(w.ok).toBe(false);
    expect(w.status).toBe(codeWatchStatus(input).status);
  });
});

describe("Learn graph (real run)", () => {
  it("finds the numeric_check range bug from the overturned Shipping tick", async () => {
    const { input, raw } = real("learn");
    const l = await runLearn(input.records, input.minEvidence, deps(raw));
    expect(l.data?.finding).toBe("check_bug");
    expect(l.data?.focus_step).toBe("numeric_check");
    expect(l.proposals[0]!.evidence_ids).toEqual(["pawlr-d83afa8e-101/2"]);
    expect(l.dropped).toEqual([]);
    expect(l.code.finding).toBe("check_bug");
    expect(l.agrees).toBe(true);
  });
  it("SYNTHETIC: a proposal citing a record that does not exist is dropped", async () => {
    const { input } = real("learn");
    const raw = withAnswer("learn", (a) => ({ ...a, proposals: [{ ...a.proposals[0], evidence_ids: ["made-up/9"] }] }));
    const l = await runLearn(input.records, 1, deps(raw));
    expect(l.proposals).toEqual([]);
    expect(l.dropped.length).toBe(1);
  });
});
