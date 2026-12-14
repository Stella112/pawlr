import { randomUUID } from "node:crypto";
import { hashConditions, requireAsset, toBaseUnits, type DeliveryConditions, type Receipt, type TickEvidence, type TickVerdict } from "@pawlr/protocol";
import { applyDispute, runDispute, type ChatTransport, type CostEntry, type ReppoClient, type VerifierDeps } from "@pawlr/verifier";
import {
  Ledger,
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
  async draft(markdown: string, ticks: number, failure: { mode: string; fromTick: number } | null, password = ""): Promise<ConsoleSession> {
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
    const conditions = buildConditions(seller, sections, { maxTicks: ticks, maxSpend: capText, sessionId: `pawlr-${randomUUID().slice(0, 12)}` });
    const s: ConsoleSession = {
      id: conditions.sessionId,
      createdAt: new Date().toISOString(),
      conditions,
      conditionsHash: hashConditions(conditions),
      sections,
      failure,
      status: "draft",
      ticks: [],
      log: [],
    };
    this.sessions.set(s.id, s);
    return s;
  }

  /** Step 2: agree with the seller, optionally stage the SIMULATED failure, then run the ticks in the background. */
  async start(id: string): Promise<ConsoleSession> {
    const s = this.sessions.get(id);
    if (!s) throw new UserError("unknown session");
    if (s.status !== "draft") throw new UserError("session already started");
    const now = Date.now();
    this.starts = this.starts.filter((t) => now - t < 3_600_000);
    if (this.starts.length >= (this.deps.maxStartsPerHour ?? 30)) throw new UserError("demo limit reached for this hour; try again later");
    this.starts.push(now);

    const seller = await this.sellerInfo();
    const agreed = await agreeSession(seller, s.conditions, s.sections, this.f());
    if (agreed !== s.conditionsHash) throw new Error("conditions hash mismatch");
    s.log.push(`Agreed with the seller. conditionsHash ${agreed}`);
    if (s.failure) {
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
        { payer, verifier: { ...this.deps.verifier, serv: this.deps.serv }, fetch: this.f(), dataDir: this.deps.dataDir },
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
    } catch (err) {
      s.status = "error";
      s.error = err instanceof Error ? err.message : String(err);
      s.log.push(`error: ${s.error}`);
    }
  }

  /** Human review of an unclear tick. Approve resumes the meter; reject pauses it. Needs the admin password. */
  async review(id: string, tick: number, decision: "approve" | "reject", password: string) {
    if (!password || password !== this.deps.adminPassword) throw new UserError("wrong admin password");
    const s = this.sessions.get(id);
    if (!s || s.status !== "review") throw new UserError("session is not in review");
    const t = s.ticks.find((x) => x.tick === tick);
    if (!t || t.verdict.verdict !== "unsure") throw new UserError("that tick is not in review");
    const decided: TickVerdict = {
      ...t.verdict,
      verdict: decision === "approve" ? "pass" : "fail",
      decidedBy: "human",
      reason: `${decision === "approve" ? "Approved" : "Rejected"} by a human reviewer. Earlier: ${t.verdict.reason}`,
    };
    new Ledger(this.deps.dataDir, s.id, s.conditionsHash).update(tick, { verdict: decided });
    t.verdict = decided;
    s.log.push(`tick ${tick}: ${decision}d by a human reviewer`);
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
    const seller = await this.sellerInfo();
    const r = await this.f()(`${seller.baseUrl}/sessions/${encodeURIComponent(id)}/evidence/${tick}`);
    if (!r.ok) throw new Error(`could not read the tick's evidence from the seller (${r.status})`);
    const served = (await r.json()) as { evidence: TickEvidence; added?: { note: string }[] };
    const section = s.sections.find((x) => x.name === served.evidence.sectionName);
    if (!section) throw new UserError(`no buyer text for section "${served.evidence.sectionName}"`);

    s.status = "disputing";
    s.disputes = { ...(s.disputes ?? {}), [tick]: { state: "waiting" } };
    s.log.push(`tick ${tick}: sent to Reppo for an independent verdict`);
    void (async () => {
      const o = await runDispute(
        { conditions: s.conditions, sectionText: section.text, evidence: served.evidence, sellerAdded: served.added, pawlrVerdict: t.verdict },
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
