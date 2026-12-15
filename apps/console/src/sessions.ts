import { randomUUID } from "node:crypto";
import { hashConditions, requireAsset, toBaseUnits, type DeliveryConditions, type Receipt, type TickEvidence, type TickVerdict } from "@pawlr/protocol";
import { adviseControl, applyDispute, buildControlInput, deliveryReceipt, draftPromise, resolveCase, runDispute, runLearn, runWatch, DEFAULT_CONTROL_POLICY, type ChatTransport, type ControlPolicy, type CostEntry, type GraphTransport, type LearnRecord, type PromiseDraft, type ReppoClient, type ResolveResult, type VerifierDeps, type WatchSnapshot } from "@pawlr/verifier";
import {
  Ledger,
  RELEVANCE_RULE,
  allJudgedTicks,
  amountFor,
  markStaged,
  sellerRecord,
  agreeSession,
  buildConditions,
  draftClaim,
  fetchSellerInfo,
  parseDocument,
  runTicks,
  sendClaim,
  PassportLimitedPayer,
  type Payer,
  type Section,
  type SellerInfo,
  type SpendLimits,
} from "@pawlr/buyer";
import type { ConsolePassport, PassportView } from "./passport.js";

export type Status = "draft" | "running" | "paused" | "review" | "disputing" | "done" | "stopped" | "error";

export interface TickView {
  tick: number;
  verdict: TickVerdict;
  sectionName?: string;
  output?: string;
}

export interface ConsoleSession {
  id: string;
  /** Secret given once, to whoever created the session. Lets them review unclear ticks in this session only. Never in view(), logs or docs. */
  ownerKey: string;
  createdAt: string;
  conditions: DeliveryConditions;
  conditionsHash: string;
  sections: Section[];
  failure: { mode: string; fromTick: number } | null;
  status: Status;
  ticks: TickView[];
  log: string[];
  receipt?: Receipt & { stoppedBecause?: string };
  stoppedBecause?: string;
  refund?: { requestId: string; receivedAt: string; note: string; amountOwed: string; ticks: number[] };
  /** Reppo disputes, by tick: the eval id and the mapped outcome. */
  disputes?: Record<number, { state: "waiting" | "done"; evalId?: string | null; route?: string | null; score?: number | null; verdict?: string; reason?: string }>;
  /** The Kite Passport session this run was checked against (null: none was active). */
  passport?: PassportView | null;
  /** Resolve graph cases (Graph Sharding), by tick: built automatically when Prove stops a session. */
  resolves?: Record<number, { state: "building" | "done"; result?: ResolveResult }>;
  /** Promise graph draft: conditions generated from the buyer's description. Both parties approve before any payment. */
  promise?: { description: string; draft: PromiseDraft; buyerApprovedHash: string | null; sellerApprovedHash: string | null };
  /** Set when the Control graph paused a session after a passed tick. */
  controlPaused?: { tick: number; action: string; reason: string } | null;
  /** A person approved continuing after a Control pause: Control is not consulted again in this session. */
  controlOverride?: boolean;
  error?: string;
}

export interface ManagerDeps {
  sellerUrl: string;
  dataDir: string;
  payer: (conditions: DeliveryConditions) => Payer;
  payerLabel: string;
  serv: ChatTransport;
  verifier: Omit<VerifierDeps, "serv">;
  limits: SpendLimits;
  adminPassword: string;
  fetch?: typeof fetch;
  maxStartsPerHour?: number;
  /** Resolve graph (PAWLR_RESOLVE_GRAPH_ID): builds the dispute case when Prove stops a session. */
  resolve?: { transport: GraphTransport; graphId: string };
  /** Promise, Control, Watch and Learn graphs (Graph Sharding). */
  promise?: { transport: GraphTransport; graphId: string };
  control?: { transport: GraphTransport; graphId: string; policy?: ControlPolicy };
  watch?: { transport: GraphTransport; graphId: string };
  learn?: { transport: GraphTransport; graphId: string };
  /** Reppo Eval Router client; disputes are offered only when it is configured. */
  reppo?: ReppoClient;
  onCost?: (c: CostEntry) => void;
  /** Kite Passport limits applied to every payment, when an approved session is active. */
  passport?: ConsolePassport;
}

export const FAILURE_MODES = ["junk", "off-topic", "stale", "empty", "injection", "subtle", "plausible-wrong-number", "plausible-wrong-claim", "plausible-wrong-entity"];
export const MAX_TICKS = 8;
const MAX_DOC_CHARS = 20_000;
const MAX_SECTIONS = 12;

export class SessionManager {
  private sessions = new Map<string, ConsoleSession>();
  private starts: number[] = [];
  private seller: SellerInfo | null = null;
  constructor(private deps: ManagerDeps) {}

  private f() {
    return this.deps.fetch ?? fetch;
  }

  async sellerInfo(): Promise<SellerInfo> {
    if (!this.seller) this.seller = await fetchSellerInfo(this.deps.sellerUrl, this.f());
    return this.seller;
  }

  get(id: string) {
    return this.sessions.get(id);
  }

  /** Step 1: show the conditions and their hash before anything is agreed. */
  async draft(markdown: string, ticks: number, failure: { mode: string; fromTick: number } | null, password = "", description = ""): Promise<ConsoleSession> {
    if (this.blockedUntil > Date.now()) throw new UserError(`Control blocked this seller until ${new Date(this.blockedUntil).toISOString()} after repeated failed ticks`);
    // The SIMULATED FAILURE switch is admin-only (agent.md §12).
    // Maris's decision (15 Nov): judges may stage a SIMULATED failure without the password. It only changes the
    // seller's output for this visitor's own session; reviews and Reppo disputes still need the admin password.
    void password;
    if (markdown.length > MAX_DOC_CHARS) throw new UserError(`document is over ${MAX_DOC_CHARS} characters`);
    const sections = parseDocument(markdown);
    if (sections.length > MAX_SECTIONS) throw new UserError(`document has more than ${MAX_SECTIONS} sections`);
    if (!Number.isInteger(ticks) || ticks < 1 || ticks > MAX_TICKS) throw new UserError(`ticks must be 1 to ${MAX_TICKS}`);
    if (failure && (!FAILURE_MODES.includes(failure.mode) || !Number.isInteger(failure.fromTick) || failure.fromTick < 1)) throw new UserError("bad simulated failure");
    const seller = await this.sellerInfo();
    // The agreed cap is exactly ticks × price (never above the console's overall MAX_SPEND).
    const d = requireAsset(seller.network, seller.assetAddress).decimals;
    const perSession = BigInt(ticks) * toBaseUnits(seller.pricePerTick, d);
    const cap = perSession < toBaseUnits(this.deps.limits.maxSpend, d) ? perSession : toBaseUnits(this.deps.limits.maxSpend, d);
    const capText = (() => { const t = cap.toString().padStart(d + 1, "0"); const w = t.slice(0, -d) || "0"; const fr = t.slice(-d).replace(/0+$/, ""); return fr ? `${w}.${fr}` : w; })();
    let conditions = buildConditions(seller, sections, { maxTicks: ticks, maxSpend: capText, sessionId: `pawlr-${randomUUID().slice(0, 12)}` });
    let promise: ConsoleSession["promise"];
    if (description.trim()) {
      if (!this.deps.promise) throw new UserError("the Promise graph is not configured on this console");
      if (description.length > 2000) throw new UserError("description is over 2000 characters");
      const d = await draftPromise(
        {
          description, sectionNames: sections.map((x) => x.name), pricePerTick: seller.pricePerTick, network: seller.network, asset: seller.assetAddress, consoleMaxTicks: MAX_TICKS,
          defaults: { ...conditions.completion, maxAgeSeconds: conditions.presence.maxAgeSeconds, rule: RELEVANCE_RULE },
        },
        this.deps.promise,
      );
      this.deps.onCost?.({ at: new Date().toISOString(), provider: "graph", purpose: "promise", model: d.call.graphId, latencyMs: d.call.latencyMs, usd: null, status: null, requestId: d.call.runId ?? undefined });
      if (d.call.ok) {
        const n = d.fields.maxTicks;
        const units = BigInt(n) * toBaseUnits(seller.pricePerTick, d0(seller));
        const capU = units < toBaseUnits(this.deps.limits.maxSpend, d0(seller)) ? units : toBaseUnits(this.deps.limits.maxSpend, d0(seller));
        conditions = { ...conditions, task: "Summarise each section of the supplied document", maxTicks: n, maxSpend: fmtUnits(capU, d0(seller)), completion: d.fields.completion, presence: d.fields.presence, relevance: { rule: d.fields.rule } };
      }
      promise = { description, draft: d, buyerApprovedHash: null, sellerApprovedHash: null };
    }
    const s: ConsoleSession = {
      id: conditions.sessionId,
      ownerKey: randomUUID(),
      createdAt: new Date().toISOString(),
      conditions,
      conditionsHash: hashConditions(conditions),
      sections,
      failure,
      status: "draft",
      ticks: [],
      log: promise ? [promise.draft.call.ok ? `Promise run ${promise.draft.call.runId}: conditions drafted from your description (${promise.draft.overall === "ready" ? "all requirements testable" : `${promise.draft.flagged.length} requirement(s) flagged`}). Approve them before anything is paid.` : `Promise graph gave no answer (${promise.draft.call.error}); default conditions shown.`] : [],
      promise,
    };
    this.sessions.set(s.id, s);
    return s;
  }

  /** Step 2: agree with the seller, optionally stage the SIMULATED failure, then run the ticks in the background. */
  async start(id: string): Promise<ConsoleSession> {
    const s = this.sessions.get(id);
    if (!s) throw new UserError("unknown session");
    if (s.status !== "draft") throw new UserError("session already started");
    if (s.promise && s.promise.buyerApprovedHash !== s.conditionsHash) throw new UserError("approve the drafted conditions first (Promise: both parties approve before any payment)");
    const now = Date.now();
    this.starts = this.starts.filter((t) => now - t < 3_600_000);
    if (this.starts.length >= (this.deps.maxStartsPerHour ?? 30)) throw new UserError("demo limit reached for this hour; try again later");
    this.starts.push(now);

    const seller = await this.sellerInfo();
    const agreed = await agreeSession(seller, s.conditions, s.sections, this.f());
    if (agreed !== s.conditionsHash) throw new Error("conditions hash mismatch");
    s.log.push(`Agreed with the seller. conditionsHash ${agreed}`);
    if (s.promise) { s.promise.sellerApprovedHash = agreed; s.log.push(`Promise: the seller approved the same conditionsHash the buyer approved`); }
    if (s.failure) {
      // Marked first: a staged failure must never count against the seller in other visitors' sessions.
      markStaged(this.deps.dataDir, s.id);
      const r = await this.f()(`${seller.baseUrl}/admin/failure`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${this.deps.adminPassword}` },
        body: JSON.stringify({ sessionId: s.id, mode: s.failure.mode, fromTick: s.failure.fromTick }),
      });
      if (!r.ok) throw new Error(`could not stage the simulated failure (${r.status})`);
      s.log.push(`SIMULATED FAILURE staged: "${s.failure.mode}" from tick ${s.failure.fromTick}`);
    }
    void this.run(s);
    return s;
  }

  private async run(s: ConsoleSession) {
    s.status = "running";
    try {
      const seller = await this.sellerInfo();
      let payer = this.deps.payer(s.conditions);
      const guard = this.deps.passport?.activeGuard() ?? null;
      s.passport = guard ? this.deps.passport!.view() : null;
      if (guard) {
        payer = new PassportLimitedPayer(payer, guard, s.conditions.pricePerTick);
        s.log.push(`Kite Passport session ${guard.session.sessionId} (approved by the owner with a passkey): every payment must fit up to ${guard.session.maxPerTx} per tick, ${guard.session.maxTotal ?? "no"} total, until ${guard.session.expiresAt}`);
      } else if (this.deps.passport) {
        s.log.push("No active Kite Passport session: only Pawlr's own spend caps apply to this run");
      }
      const res = await runTicks(
        { seller, conditions: s.conditions, conditionsHash: s.conditionsHash, sections: s.sections, limits: this.deps.limits },
        { payer, verifier: { ...this.deps.verifier, serv: this.deps.serv }, fetch: this.f(), dataDir: this.deps.dataDir, control: this.deps.control && !s.controlOverride ? (v, h, spent) => this.consultControl(s, v, h, spent) : undefined },
        {
          log: (l) => s.log.push(l),
          onTick: (v: TickVerdict, ev?: TickEvidence) => {
            s.ticks = s.ticks.filter((t) => t.tick !== v.tick);
            s.ticks.push({ tick: v.tick, verdict: v, sectionName: ev?.sectionName, output: ev?.output });
            s.ticks.sort((a, b) => a.tick - b.tick);
          },
        },
      );
      s.receipt = { ...res.receipt, stoppedBecause: res.stoppedBecause };
      s.stoppedBecause = res.stoppedBecause;
      const last = res.receipt.ticks[res.receipt.ticks.length - 1];
      s.status = last?.verdict === "fail" ? "paused" : last?.verdict === "unsure" ? "review" : res.stoppedBecause === "all ticks done" ? "done" : "stopped";
      if (last?.verdict === "pass" && last.control && last.control.applied !== "release" && res.stoppedBecause.startsWith("CONTROL")) {
        s.status = "review";
        s.controlPaused = { tick: last.tick, action: last.control.applied, reason: last.control.reason };
      }
      if (last?.control?.applied === "block_seller") {
        if (s.failure) s.log.push("Control: the seller would be blocked, but this failure was staged, so other sessions are not affected");
        else this.blockSeller(s);
      }
      // Handoff: Prove stopped the session on a paid tick, so Resolve builds the dispute case.
      if (last && last.verdict !== "pass" && last.payment.txHash && this.deps.resolve) void this.buildCase(s, last.tick);
    } catch (err) {
      s.status = "error";
      s.error = err instanceof Error ? err.message : String(err);
      s.log.push(`error: ${s.error}`);
    }
  }

  private blockedUntil = 0;
  private watchCache: { at: number; value: unknown } | null = null;
  private learnCache: { at: number; value: unknown } | null = null;

  private blockSeller(s: ConsoleSession) {
    this.blockedUntil = Date.now() + 10 * 60_000;
    s.log.push(`Control: seller blocked for new sessions until ${new Date(this.blockedUntil).toISOString()}`);
  }

  /** Approve: the buyer approves the drafted conditions (by hash). */
  approve(id: string, conditionsHash: string) {
    const s = this.sessions.get(id);
    if (!s || s.status !== "draft") throw new UserError("only a draft can be approved");
    if (conditionsHash !== s.conditionsHash) throw new UserError("those are not the current conditions");
    if (s.promise) s.promise.buyerApprovedHash = conditionsHash;
    s.log.push(`Buyer approved conditionsHash ${conditionsHash}`);
    return s;
  }

  /** Graph D (Control): advice after each verdict. runTicks applies it only if it tightens. */
  private async consultControl(s: ConsoleSession, v: TickVerdict, history: TickVerdict[], spent: string) {
    const c = this.deps.control!;
    const policy = c.policy ?? DEFAULT_CONTROL_POLICY;
    const seller = sellerRecord(this.deps.dataDir, policy.windowMinutes, Date.now(), s.id);
    // The ledger does not hold this tick's verdict yet: count it here.
    const withThis = { recentTicks: seller.recentTicks + 1, recentFails: seller.recentFails + (v.verdict === "fail" ? 1 : 0), recentUnsure: seller.recentUnsure + (v.verdict === "unsure" ? 1 : 0) };
    const advice = await adviseControl(buildControlInput(v, history, s.conditions, spent, withThis, policy), c);
    this.deps.onCost?.({ at: new Date().toISOString(), provider: "graph", purpose: "control", model: advice.graphId, latencyMs: advice.latencyMs, usd: null, status: null, requestId: advice.runId ?? undefined });
    s.log.push(`tick ${v.tick}: Control run ${advice.runId ?? "-"}: risk ${advice.risk ?? "-"}, recommends ${advice.recommended ?? "nothing"}, applied ${advice.applied}`);
    const { call, ...rest } = advice;
    void call;
    return rest;
  }

  /** Graph E (Watch): a snapshot of the last hour, measured by code, read by the graph. Cached for 60 s. */
  async watch() {
    if (!this.deps.watch) throw new UserError("the Watch graph is not configured on this console");
    if (this.watchCache && Date.now() - this.watchCache.at < 60_000) return this.watchCache.value;
    const windowMinutes = 60;
    const since = Date.now() - windowMinutes * 60_000;
    const t0 = Date.now();
    let healthOk = false;
    let seller: SellerInfo | null = null;
    try { this.seller = null; seller = await this.sellerInfo(); healthOk = true; } catch { /* down */ }
    const healthLatencyMs = healthOk ? Date.now() - t0 : -1;
    const recent = [...this.sessions.values()].filter((x) => Date.parse(x.createdAt) >= since && x.status !== "draft");
    const ticks = recent.flatMap((x) => x.ticks.map((t) => t.verdict));
    const graphRuns = ticks.filter((v) => v.graph);
    const graphErrors = graphRuns.filter((v) => !v.graph!.stepsRun.length);
    const d = seller ? d0(seller) : 6;
    const sum = (xs: string[]) => fmtUnits(xs.reduce((a, b) => a + toBaseUnits(b, d), 0n), d);
    const snapshot: WatchSnapshot = {
      takenAt: new Date().toISOString(),
      seller: { healthOk, healthLatencyMs, network: seller?.network ?? "", asset: seller?.assetAddress ?? "", pricePerTick: seller?.pricePerTick ?? "" },
      windowMinutes,
      sessions: { started: recent.length, done: recent.filter((x) => x.status === "done").length, paused: recent.filter((x) => x.status === "paused").length, review: recent.filter((x) => x.status === "review").length, error: recent.filter((x) => x.status === "error").length },
      ticks: { paid: ticks.length, pass: ticks.filter((v) => v.verdict === "pass").length, fail: ticks.filter((v) => v.verdict === "fail").length, unsure: ticks.filter((v) => v.verdict === "unsure").length, latenciesMs: ticks.map((v) => Math.round(v.latencyMs)) },
      spend: { spent: sum(ticks.map((v) => v.payment.amount)), cap: sum(recent.map((x) => x.conditions.maxSpend)) },
      graphs: { runs: graphRuns.length, errors: graphErrors.length, lastError: graphErrors.length ? graphErrors[graphErrors.length - 1]!.reason.slice(0, 200) : "" },
      sla: { maxHealthLatencyMs: 2000, maxTickP95Ms: 15000, maxFailRate: 0.5 },
    };
    const r = await runWatch(snapshot, this.deps.watch);
    this.deps.onCost?.({ at: new Date().toISOString(), provider: "graph", purpose: "watch", model: r.graphId, latencyMs: r.latencyMs, usd: null, status: null, requestId: r.runId ?? undefined });
    const value = { snapshot, ...r };
    this.watchCache = { at: Date.now(), value };
    return value;
  }

  /** Graph F (Learn): reads the buyer's judged ticks and proposes fixes. Never applied automatically. Cached 5 min. */
  async learn() {
    if (!this.deps.learn) throw new UserError("the Learn graph is not configured on this console");
    if (this.learnCache && Date.now() - this.learnCache.at < 5 * 60_000) return this.learnCache.value;
    const texts = new Map<string, string>();
    for (const x of this.sessions.values()) for (const sec of x.sections) texts.set(sec.sourceHash, sec.text);
    const records: LearnRecord[] = allJudgedTicks(this.deps.dataDir, 200).filter(({ entry }) => entry.verdict?.graph).slice(0, 60).map(({ sessionId, entry }) => {
      const v = entry.verdict!;
      const overturnedBy = v.decidedBy === "reppo" || v.decidedBy === "human" ? v.decidedBy : "";
      const earlier = /Earlier Pawlr ruling: (pass|fail|unsure)/.exec(v.reason)?.[1] as LearnRecord["firstVerdict"] | undefined;
      const firstVerdict = overturnedBy === "reppo" ? (earlier ?? "fail") : overturnedBy === "human" ? "unsure" : v.verdict;
      return {
        id: `${sessionId}/${entry.tick}`, section: entry.evidence?.sectionName ?? "", finalVerdict: v.verdict, firstVerdict,
        decidedByStep: v.graph?.decidedByStep ?? v.decidedBy, overturnedBy: firstVerdict === v.verdict ? "" : overturnedBy,
        reason: v.reason.slice(0, 400), output: entry.evidence?.output ?? "", sourceText: entry.evidence ? texts.get(entry.evidence.sourceHash) ?? "" : "",
        mismatches: v.graph?.mismatches ?? [],
      };
    });
    const r = await runLearn(records, 1, this.deps.learn);
    this.deps.onCost?.({ at: new Date().toISOString(), provider: "graph", purpose: "learn", model: r.graphId, latencyMs: r.latencyMs, usd: null, status: null, requestId: r.runId ?? undefined });
    const value = { records: records.length, ...r };
    this.learnCache = { at: Date.now(), value };
    return value;
  }

  /** Fetches the seller's served evidence (and anything the seller added) for a tick. */
  private async servedEvidence(id: string, tick: number) {
    const seller = await this.sellerInfo();
    const r = await this.f()(`${seller.baseUrl}/sessions/${encodeURIComponent(id)}/evidence/${tick}`);
    if (!r.ok) throw new Error(`could not read the tick's evidence from the seller (${r.status})`);
    return (await r.json()) as { evidence: TickEvidence; added?: { note: string }[] };
  }

  /** Graph B (Resolve): builds the dispute case for a stopped tick. Never throws; never moves money. */
  async buildCase(s: ConsoleSession, tick: number): Promise<ResolveResult | null> {
    if (!this.deps.resolve) return null;
    s.resolves = { ...(s.resolves ?? {}), [tick]: { state: "building" } };
    s.log.push(`tick ${tick}: handed to the Resolve graph to build the dispute case`);
    try {
      const served = await this.servedEvidence(s.id, tick);
      const section = s.sections.find((x) => x.name === served.evidence.sectionName);
      if (!section) throw new Error(`no buyer text for section "${served.evidence.sectionName}"`);
      const verdicts = s.receipt?.ticks ?? s.ticks.map((t) => t.verdict);
      const result = await resolveCase(
        { conditions: s.conditions, conditionsHash: s.conditionsHash, tick, verdicts, sectionText: section.text, evidence: served.evidence, sellerAdded: served.added, expectedAmount: (t) => amountFor(t, s.conditions) },
        this.deps.resolve,
      );
      this.deps.onCost?.({ at: new Date().toISOString(), provider: "graph", purpose: "dispute", model: result.graphId, latencyMs: result.latencyMs, usd: null, status: null, requestId: result.runId ?? undefined });
      s.resolves[tick] = { state: "done", result };
      s.log.push(result.ok
        ? `tick ${tick}: Resolve run ${result.runId}: ${result.dispute_class}, ${result.disputedTicks.length} disputed tick(s), ${result.amountOwed} owed if refunded${result.corrections.length ? ` (code corrected: ${result.corrections.join("; ")})` : ""}`
        : `tick ${tick}: Resolve graph gave no case (${result.error}); the dispute will use the standard Reppo input`);
      return result;
    } catch (err) {
      s.resolves![tick] = { state: "done" };
      s.log.push(`tick ${tick}: Resolve failed: ${(err as Error).message}`);
      return null;
    }
  }

  /** Proof-of-delivery receipt for one paid tick (portable JSON, not signed). */
  async deliveryReceipt(id: string, tick: number) {
    const s = this.sessions.get(id);
    if (!s) throw new UserError("unknown session");
    const t = s.ticks.find((x) => x.tick === tick);
    if (!t) throw new UserError("no such tick");
    const served = await this.servedEvidence(id, tick);
    const d = s.disputes?.[tick];
    return deliveryReceipt({
      conditions: s.conditions,
      conditionsHash: s.conditionsHash,
      evidence: served.evidence,
      verdict: t.verdict,
      resolve: s.resolves?.[tick]?.result ?? null,
      reviewer: d?.state === "done" ? { evalId: d.evalId ?? null, route: d.route ?? null, verdict: d.verdict ?? "unsure" } : null,
    });
  }

  /**
   * Human review of an unclear tick. Approve resumes the meter; reject pauses it.
   * Allowed for the session's owner (the buyer in the demo, by ownerKey) or with the admin password.
   * Overriding a Control pause always needs the admin password.
   */
  async review(id: string, tick: number, decision: "approve" | "reject", password: string, ownerKey = "") {
    const isAdmin = !!password && password === this.deps.adminPassword;
    const s = this.sessions.get(id);
    const isOwner = !!s && !!ownerKey && ownerKey === s.ownerKey;
    if (!isAdmin && !isOwner) throw new UserError(password ? "wrong admin password" : "only the person who started this session, or an admin, can review it");
    if (!s || s.status !== "review") throw new UserError("session is not in review");
    if (s.controlPaused && !isAdmin) throw new UserError("overriding a Control pause needs the admin password");
    if (s.controlPaused && s.controlPaused.tick === tick) {
      s.log.push(`tick ${tick}: Control pause ${decision === "approve" ? "overridden by a person; Control is not consulted again in this session" : "upheld by a person"}`);
      s.controlPaused = null;
      if (decision === "approve") { s.controlOverride = true; void this.run(s); } else s.status = "paused";
      return s;
    }
    const t = s.ticks.find((x) => x.tick === tick);
    if (!t || t.verdict.verdict !== "unsure") throw new UserError("that tick is not in review");
    const decided: TickVerdict = {
      ...t.verdict,
      verdict: decision === "approve" ? "pass" : "fail",
      decidedBy: "human",
      reason: `${decision === "approve" ? "Approved" : "Rejected"} by ${isAdmin ? "a human reviewer" : "the buyer who started this session"}. Earlier: ${t.verdict.reason}`,
    };
    new Ledger(this.deps.dataDir, s.id, s.conditionsHash).update(tick, { verdict: decided });
    t.verdict = decided;
    s.log.push(`tick ${tick}: ${decision === "approve" ? "approved" : "rejected"} by ${isAdmin ? "a human reviewer" : "the buyer who started this session"}`);
    if (decision === "approve") void this.run(s);
    else s.status = "paused";
    return s;
  }

  /**
   * Dispute a failed or unclear tick: Reppo gives an independent verdict (agent.md §9 step 10).
   * Sends the conditions, the buyer's section text, the served evidence, anything the seller added
   * and Pawlr's ruling. Only a Reppo "ship" (mapped to pass) resumes the meter. Needs the admin
   * password, because each dispute spends Reppo credits.
   */
  async dispute(id: string, tick: number, password: string) {
    if (!this.deps.reppo) throw new UserError("Reppo is not configured on this console");
    if (!password || password !== this.deps.adminPassword) throw new UserError("wrong admin password");
    const s = this.sessions.get(id);
    if (!s || (s.status !== "paused" && s.status !== "review")) throw new UserError("only a paused or in-review session can be disputed");
    const t = s.ticks.find((x) => x.tick === tick);
    if (!t || t.verdict.verdict === "pass") throw new UserError("only a failed or unclear tick can be disputed");
    if (s.ticks.some((x) => x.tick > tick)) throw new UserError("only the tick that stopped the session can be disputed");
    const served = await this.servedEvidence(id, tick);
    const section = s.sections.find((x) => x.name === served.evidence.sectionName);
    if (!section) throw new UserError(`no buyer text for section "${served.evidence.sectionName}"`);

    s.status = "disputing";
    s.disputes = { ...(s.disputes ?? {}), [tick]: { state: "waiting" } };
    s.log.push(`tick ${tick}: sent to Reppo for an independent verdict`);
    void (async () => {
      // Resolve graph builds (or rebuilds, if the seller added evidence since) the case; its reviewer text goes to Reppo.
      const prior = s.resolves?.[tick]?.result;
      const rebuilt = this.deps.resolve && (!prior || (served.added?.length ?? 0) > 0) ? await this.buildCase(s, tick) : prior;
      const o = await runDispute(
        { conditions: s.conditions, sectionText: section.text, evidence: served.evidence, sellerAdded: served.added, pawlrVerdict: t.verdict, reviewerInput: rebuilt?.ok ? rebuilt.reviewerInput : undefined },
        this.deps.reppo!,
      );
      this.deps.onCost?.({ at: new Date().toISOString(), provider: "reppo", purpose: "dispute", model: "reppo-eval-router", latencyMs: o.latencyMs, usd: null, credits: o.credits, status: null, requestId: o.evalId ?? undefined });
      const decided = applyDispute(t.verdict, o);
      new Ledger(this.deps.dataDir, s.id, s.conditionsHash).update(tick, { verdict: decided });
      t.verdict = decided;
      if (s.receipt) s.receipt = { ...s.receipt, ticks: s.receipt.ticks.map((v) => (v.tick === tick ? decided : v)) };
      s.disputes![tick] = { state: "done", evalId: o.evalId, route: o.route, score: o.score, verdict: o.verdict, reason: o.reason };
      s.log.push(`tick ${tick}: Reppo ${o.evalId ? `eval ${o.evalId} ` : ""}route ${o.route ?? "none"} -> ${o.verdict}`);
      if (o.verdict === "pass") void this.run(s);
      else s.status = o.verdict === "fail" ? "paused" : "review";
    })();
    return s;
  }

  async claim(id: string, ticks: number[]) {
    const s = this.sessions.get(id);
    if (!s?.receipt) throw new UserError("no receipt yet");
    if (!ticks.length) throw new UserError("pick at least one tick");
    const paid = new Set(s.receipt.ticks.map((t) => t.tick));
    if (!ticks.every((t) => paid.has(t))) throw new UserError("you can only claim ticks that were paid");
    return draftClaim({ conditions: s.conditions, conditionsHash: s.conditionsHash, ticks, verdicts: s.receipt.ticks }, this.deps.serv);
  }

  async sendClaim(id: string, claim: Parameters<typeof sendClaim>[1]) {
    const s = this.sessions.get(id);
    if (!s) throw new UserError("unknown session");
    const r = await sendClaim((await this.sellerInfo()).baseUrl, claim, this.f());
    s.refund = { ...r, amountOwed: claim.amountOwed, ticks: claim.ticks };
    return r;
  }
}

export class UserError extends Error {}

const d0 = (seller: SellerInfo) => requireAsset(seller.network, seller.assetAddress).decimals;
function fmtUnits(u: bigint, d: number) {
  const t = u.toString().padStart(d + 1, "0");
  const w = t.slice(0, -d) || "0";
  const fr = t.slice(-d).replace(/0+$/, "");
  return fr ? `${w}.${fr}` : w;
}
