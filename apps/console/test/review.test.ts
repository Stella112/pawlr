import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createConsoleApp } from "../src/app.js";
import { SessionManager } from "../src/sessions.js";

const ADMIN = "test-admin";
const DOC = "# Refunds\nCustomers may request a refund within 30 days of purchase.";
let mgr: SessionManager, app: ReturnType<typeof createConsoleApp>, resumed: string[];

beforeEach(() => {
  mgr = new SessionManager({ sellerUrl: "https://seller.example", dataDir: mkdtempSync(join(tmpdir(), "pawlr-console-")), adminPassword: ADMIN, limits: { maxSpend: "0.01", maxPerTick: "0.001" } } as any);
  mgr.sellerInfo = async () => ({ baseUrl: "https://seller.example", payTo: "0x" + "1".repeat(40), network: "eip155:2368", assetAddress: "0x00896b48a72646391502c034d7147ab13414c966", assetSymbol: "pUSD", pricePerTick: "0.001" }) as any;
  resumed = [];
  (mgr as any).run = async (s: any) => { s.status = "running"; resumed.push(s.id); };
  app = createConsoleApp(mgr, {} as any);
});
const post = async (path: string, body: unknown) => {
  const r = await app.request(`/console/api${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as any };
};
/** A session waiting for review on an unclear tick 1. */
async function inReview() {
  const { body } = await post("/sessions", { markdown: DOC, ticks: 1 });
  const s = mgr.get(body.id) as any;
  s.ticks = [{ tick: 1, verdict: { tick: 1, verdict: "unsure", decidedBy: "graph", reason: "quote not found", checks: {}, payment: { txHash: "0x1" } } }];
  const { Ledger } = await import("@pawlr/buyer");
  new Ledger((mgr as any).deps.dataDir, s.id, s.conditionsHash).beginPayment(1, "https://seller.example/tick");
  s.status = "review";
  return { id: body.id as string, key: body.ownerKey as string, s };
}

describe("review of unclear ticks", () => {
  it("the owner approves without a password, and the session resumes", async () => {
    const { id, key, s } = await inReview();
    const r = await post(`/sessions/${id}/review`, { tick: 1, decision: "approve", ownerKey: key });
    expect(r.status).toBe(200);
    expect(s.ticks[0].verdict).toMatchObject({ verdict: "pass", decidedBy: "human" });
    expect(resumed).toEqual([id]);
  });

  it("the owner can reject, and nothing resumes", async () => {
    const { id, key, s } = await inReview();
    await post(`/sessions/${id}/review`, { tick: 1, decision: "reject", ownerKey: key });
    expect(s.status).toBe("paused");
    expect(resumed).toEqual([]);
  });

  it("the session ID alone, another session's key, or a bad decision is refused", async () => {
    const { id, key } = await inReview();
    const other = await inReview();
    for (const body of [{}, { ownerKey: "" }, { ownerKey: other.key }, { password: "wrong" }]) {
      expect((await post(`/sessions/${id}/review`, { tick: 1, decision: "approve", ...body })).status).toBe(400);
    }
    expect((await post(`/sessions/${id}/review`, { tick: 1, decision: "maybe", ownerKey: key })).status).toBe(400);
    expect(resumed).toEqual([]);
  });

  it("the key is given once, at creation, and never shown again", async () => {
    const { id, key } = await inReview();
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    const text = await (await app.request(`/console/api/sessions/${id}`)).text();
    expect(text).not.toContain(key);
    expect(text).not.toContain("ownerKey");
  });

  it("a Control pause and a Reppo dispute still need the admin password", async () => {
    const { id, key, s } = await inReview();
    (mgr as any).deps.reppo = {};
    expect((await post(`/sessions/${id}/dispute`, { tick: 1, ownerKey: key })).body.error).toMatch(/admin password/);
    s.ticks[0].verdict.verdict = "pass";
    s.controlPaused = { tick: 1, action: "pause", reason: "r" };
    expect((await post(`/sessions/${id}/review`, { tick: 1, decision: "approve", ownerKey: key })).body.error).toMatch(/admin password/);
    expect((await post(`/sessions/${id}/review`, { tick: 1, decision: "approve", password: ADMIN })).status).toBe(200);
  });
});
