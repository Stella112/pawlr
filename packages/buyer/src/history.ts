import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { LedgerEntry, LedgerFile } from "./ledger.js";

/**
 * The seller's verified track record with this buyer, read from the buyer's own ledgers
 * (data/ledger/*.json): every paid tick in the window and its final verdict, after any
 * reviewer or human decision. Used by the Control graph. One console talks to one seller,
 * so every ledger in dataDir is that seller's.
 */
export function sellerRecord(dataDir: string, windowMinutes: number, now = Date.now()) {
  const dir = join(dataDir, "ledger");
  const since = now - windowMinutes * 60_000;
  const out = { recentTicks: 0, recentFails: 0, recentUnsure: 0 };
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".json")) continue;
    let file: LedgerFile;
    try { file = JSON.parse(readFileSync(join(dir, f), "utf8")); } catch { continue; }
    for (const e of Object.values(file.ticks ?? {}) as LedgerEntry[]) {
      const t = Date.parse(e.paidAt ?? e.startedAt);
      if (!e.verdict || !(t >= since)) continue;
      out.recentTicks++;
      if (e.verdict.verdict === "fail") out.recentFails++;
      if (e.verdict.verdict === "unsure") out.recentUnsure++;
    }
  }
  return out;
}

/** Every judged tick in the buyer's ledgers, newest first: the input to Watch and Learn. */
export function allJudgedTicks(dataDir: string, limit = 200) {
  const dir = join(dataDir, "ledger");
  if (!existsSync(dir)) return [];
  const rows: { sessionId: string; entry: LedgerEntry }[] = [];
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".json")) continue;
    try {
      const file = JSON.parse(readFileSync(join(dir, f), "utf8")) as LedgerFile;
      for (const e of Object.values(file.ticks ?? {})) if (e.verdict) rows.push({ sessionId: file.sessionId, entry: e });
    } catch { /* skip unreadable */ }
  }
  return rows.sort((a, b) => Date.parse(b.entry.paidAt ?? b.entry.startedAt) - Date.parse(a.entry.paidAt ?? a.entry.startedAt)).slice(0, limit);
}
