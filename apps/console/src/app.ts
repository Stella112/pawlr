import { readFileSync } from "node:fs";
import { Hono } from "hono";
import type { ConsoleSession } from "./sessions.js";
import { FAILURE_MODES, MAX_TICKS, SessionManager, UserError } from "./sessions.js";
import type { ConsolePassport } from "./passport.js";

const PAGE = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const DEMO_DOC = readFileSync(new URL("../public/demo-document.md", import.meta.url), "utf8");

export interface ConsoleInfo {
  sellerUrl: string;
  payerLabel: string;
  settlement: string;
  assetSymbol: string;
  explorer: string;
  reppo: boolean;
  dolphin: string | null;
  /** gr_ id of the Prove graph when PAWLR_VERIFIER=graph, else null. */
  graph?: string | null;
  /** gr_ id of the Resolve graph, else null. */
  resolveGraph?: string | null;
  /** gr_ ids of the Promise, Control, Watch and Learn graphs (null when not configured). */
  shards?: { promise: string | null; control: string | null; watch: string | null; learn: string | null };
}

/** Public view of a session. Never includes secrets. */
function view(s: ConsoleSession) {
  return {
    id: s.id,
    status: s.status,
    conditions: s.conditions,
    conditionsHash: s.conditionsHash,
    failure: s.failure,
    ticks: s.ticks,
    log: s.log.slice(-60),
    receipt: s.receipt ?? null,
    stoppedBecause: s.stoppedBecause ?? null,
    refund: s.refund ?? null,
    disputes: s.disputes ?? {},
    resolves: s.resolves ?? {},
    promise: s.promise ?? null,
    controlPaused: s.controlPaused ?? null,
    controlOverride: !!s.controlOverride,
    passport: s.passport ?? null,
    error: s.error ?? null,
  };
}

/** Console API under /console (served at https://pawlr.vercel.app/console). */
export function createConsoleApp(mgr: SessionManager, info: ConsoleInfo, passport?: ConsolePassport, adminPassword = "") {
  const app = new Hono().basePath("/console");

  app.onError((err, c) => {
    if (err instanceof UserError) return c.json({ error: err.message }, 400);
    console.error(err);
    return c.json({ error: err.message }, 500);
  });

  app.get("/", (c) => c.html(PAGE));
  app.get("/api/info", async (c) => {
    const seller = await mgr.sellerInfo();
    return c.json({ ...info, seller, demoDocument: DEMO_DOC, failureModes: FAILURE_MODES, maxTicks: MAX_TICKS });
  });

  app.post("/api/sessions", async (c) => {
    const b = await c.req.json<{ markdown?: string; ticks?: number; failure?: { mode: string; fromTick: number } | null; password?: string; description?: string }>();
    const s = await mgr.draft(String(b.markdown ?? ""), Number(b.ticks ?? 5), b.failure ?? null, String(b.password ?? ""), String(b.description ?? ""));
    // ownerKey is returned here only: it lets this browser review unclear ticks in its own session.
    return c.json({ ...view(s), ownerKey: s.ownerKey }, 201);
  });
  app.post("/api/sessions/:id/approve", async (c) => c.json(view(mgr.approve(c.req.param("id"), String((await c.req.json<{ conditionsHash?: string }>()).conditionsHash ?? "")))));
  app.get("/api/watch", async (c) => c.json(await mgr.watch()));
  app.post("/api/learn", async (c) => c.json(await mgr.learn()));
  app.post("/api/sessions/:id/start", async (c) => c.json(view(await mgr.start(c.req.param("id")))));
  app.get("/api/sessions/:id", (c) => {
    const s = mgr.get(c.req.param("id"));
    return s ? c.json(view(s)) : c.json({ error: "unknown session" }, 404);
  });
  app.post("/api/sessions/:id/review", async (c) => {
    const b = await c.req.json<{ tick: number; decision: "approve" | "reject"; password?: string; ownerKey?: string }>();
    if (b.decision !== "approve" && b.decision !== "reject") return c.json({ error: "decision must be approve or reject" }, 400);
    return c.json(view(await mgr.review(c.req.param("id"), Number(b.tick), b.decision, String(b.password ?? ""), String(b.ownerKey ?? ""))));
  });
  app.get("/api/sessions/:id/receipts/:tick", async (c) => c.json(await mgr.deliveryReceipt(c.req.param("id"), Number(c.req.param("tick")))));
  app.post("/api/sessions/:id/dispute", async (c) => {
    const b = await c.req.json<{ tick: number; password: string }>();
    return c.json(view(await mgr.dispute(c.req.param("id"), Number(b.tick), String(b.password ?? ""))));
  });
  app.post("/api/sessions/:id/claim", async (c) => {
    const b = await c.req.json<{ ticks: number[] }>();
    return c.json(await mgr.claim(c.req.param("id"), (b.ticks ?? []).map(Number)));
  });
  app.post("/api/sessions/:id/claim/send", async (c) => {
    const b = await c.req.json<{ claim: any }>();
    return c.json(await mgr.sendClaim(c.req.param("id"), b.claim));
  });
  // Kite Passport: anyone can see the owner's approved session; only the owner can request a new one.
  app.get("/api/passport", (c) => c.json(passport ? passport.view() : { state: "none" }));
  app.post("/api/passport/request", async (c) => {
    if (!passport) throw new UserError("Kite Passport is not configured on this server");
    const b = await c.req.json<{ password?: string }>();
    if (!adminPassword || String(b.password ?? "") !== adminPassword) throw new UserError("wrong admin password");
    return c.json(await passport.request());
  });
  app.post("/api/passport/refresh", async (c) => {
    if (!passport) throw new UserError("Kite Passport is not configured on this server");
    const b = await c.req.json<{ password?: string }>().catch(() => ({}) as { password?: string });
    const v = await passport.refresh();
    const owner = adminPassword && String(b.password ?? "") === adminPassword;
    return c.json({ ...v, approvalUrl: owner ? passport.approvalUrl() : null });
  });
  return app;
}
