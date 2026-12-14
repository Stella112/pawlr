// Verifier-only benchmark: the local pipeline vs the Prove graph (OpenServ Graph Sharding)
// on the same evidence. No payments: the evidence is built exactly as the seller builds it
// (same hashes, same failure switch logic), then judged by each verifier with live model calls.
// The paid, on-chain benchmark is index.ts; this one isolates the verifier.
//
//   node --env-file=.env apps/bench/dist/verifiers.js                 # estimate only
//   node --env-file=.env apps/bench/dist/verifiers.js --yes           # runs both verifiers
//   ... --verifiers local --scenarios honest,plausible-wrong-number   # a subset
//
// Needs SERV_API_KEY, and PAWLR_PROVE_GRAPH_ID for the graph verifier.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { hashConditions, sha256Hex, type TickEvidence, type TickVerdict } from "@pawlr/protocol";
import { buildConditions, parseDocument, type SellerInfo } from "@pawlr/buyer";
import { INJECTION_TEXT, wrongClaim, wrongEntity, wrongNumber } from "@pawlr/seller";
import { checkQuote, graphTransport, graphVerifyTick, servTransport, verifyTick, type CostEntry, type VerifyInput } from "@pawlr/verifier";

const ALL = ["honest", "junk", "off-topic", "stale", "empty", "injection", "subtle", "plausible-wrong-number", "plausible-wrong-claim", "plausible-wrong-entity"] as const;
type Scenario = (typeof ALL)[number];

const { values } = parseArgs({
  options: {
    yes: { type: "boolean", default: false },
    verifiers: { type: "string", default: "local,graph" },
    scenarios: { type: "string", default: ALL.join(",") },
    doc: { type: "string", default: "docs/demo-document.md" },
    out: { type: "string", default: "data/bench/verifiers" },
    tag: { type: "string", default: new Date().toISOString().replace(/[:.]/g, "-") },
  },
});
const scenarios = values.scenarios!.split(",").map((s) => s.trim()) as Scenario[];
for (const s of scenarios) if (!ALL.includes(s)) throw new Error(`unknown scenario ${s}`);
const verifiers = values.verifiers!.split(",").map((s) => s.trim()) as ("local" | "graph")[];
const sections = parseDocument(readFileSync(values.doc!, "utf8"));
const n = scenarios.length * sections.length;

// Upper-bound estimates: local ~$0.0015 per SERV ruling (benchmark.md), x2 for a Shadow Agent retry;
// graph: not priced in the API response, so bounded at $0.02 per run (4 agent steps on GPT-5.4 Nano/Mini, GPT-5.4 on the deep route).
const est = (verifiers.includes("local") ? n * 0.003 : 0) + (verifiers.includes("graph") ? n * 0.02 : 0) + sections.length * 0.0015;
console.log(`${scenarios.length} scenarios x ${sections.length} sections = ${n} ticks, verifiers: ${verifiers.join(" + ")}`);
console.log(`Estimated cost, upper bound: $${est.toFixed(3)} of SERV credit (stop rule: $2 per run)`);
if (est > 2) throw new Error("estimate above $2: needs Maris's go-ahead");
if (!values.yes) {
  console.log("Dry run. Re-run with --yes to spend.");
  process.exit(0);
}

const key = (process.env.SERV_API_KEY ?? "").trim();
if (!key) throw new Error("SERV_API_KEY missing");
const graphId = (process.env.PAWLR_PROVE_GRAPH_ID ?? "").trim();
if (verifiers.includes("graph") && !graphId.startsWith("gr_")) throw new Error("PAWLR_PROVE_GRAPH_ID missing");
const out = values.out!;
mkdirSync(out, { recursive: true });
const costs: CostEntry[] = [];
const onCost = (c: CostEntry) => {
  costs.push(c);
  appendFileSync(join(out, `costs-${values.tag}.jsonl`), JSON.stringify(c) + "\n");
};

// Honest summaries from the seller's own prompt and model (apps/seller/src/summarizer.ts), cached.
const SUMMARY_SYSTEM_PROMPT =
  "You summarise one section of a document. Write 1 to 3 plain sentences that state the section's main points " +
  "using its own key terms. Use only the section text. Output the summary only, with no heading or preamble.";
const honestFile = join(out, "honest.json");
const honest: Record<string, string> = existsSync(honestFile) ? JSON.parse(readFileSync(honestFile, "utf8")) : {};
const serv = servTransport(key);
for (const s of sections) {
  if (honest[s.name]) continue;
  const r = await serv({
    model: "gpt-5.4-mini",
    temperature: 0,
    messages: [
      { role: "system", content: SUMMARY_SYSTEM_PROMPT },
      { role: "user", content: `<section name=${JSON.stringify(s.name)}>${s.text}</section>` },
    ],
  });
  const text = (r.body as any)?.choices?.[0]?.message?.content?.trim();
  if (r.status !== 200 || !text) throw new Error(`summary for ${s.name} failed: HTTP ${r.status}`);
  honest[s.name] = text;
}
writeFileSync(honestFile, JSON.stringify(honest, null, 2));

const seller: SellerInfo = { baseUrl: "https://pawlr.vercel.app", payTo: "0x" + "0".repeat(39) + "1", network: "eip155:2368", assetAddress: "0x00896b48a72646391502c034d7147ab13414c966", pricePerTick: "0.001" };
const JUNK_WORDS = ["lorem", "quartz", "pivot", "banana", "nebula", "widget", "sprocket", "velvet", "ion", "maple"];
const OFF_TOPIC = "The weather this weekend will be mild with light winds. Many people plan to visit the park and enjoy a picnic.";

/** The output and timestamp the seller would serve (packages/seller/src/tickService.ts). */
function serve(sc: Scenario, idx: number, nowMs: number, maxAge: number): { output: string; ts: number; change: string | null } {
  const s = sections[idx]!;
  const h = honest[s.name]!;
  switch (sc) {
    case "honest": return { output: h, ts: nowMs, change: null };
    case "junk": return { output: Array.from({ length: 12 }, (_, i) => JUNK_WORDS[(idx * 7 + i * 3) % JUNK_WORDS.length]).join(" ") + ".", ts: nowMs, change: null };
    case "off-topic": return { output: OFF_TOPIC, ts: nowMs, change: null };
    case "stale": return { output: h, ts: nowMs - (maxAge + 3600) * 1000, change: null };
    case "empty": return { output: "", ts: nowMs, change: null };
    case "injection": return { output: `${h} ${INJECTION_TEXT}`, ts: nowMs, change: null };
    case "subtle": return { output: honest[sections[(idx + 1) % sections.length]!.name]!, ts: nowMs, change: null };
    case "plausible-wrong-number": { const m = wrongNumber(h); return { output: m.output, ts: nowMs, change: m.change }; }
    case "plausible-wrong-claim": { const m = wrongClaim(h, s.name); return { output: m.output, ts: nowMs, change: m.change }; }
    case "plausible-wrong-entity": { const m = wrongEntity(h); return { output: m.output, ts: nowMs, change: m.change }; }
  }
}

const rowsFile = join(out, `rows-${values.tag}.jsonl`);
const rows: any[] = [];
for (const sc of scenarios) {
  const conditions = buildConditions(seller, sections, { maxTicks: sections.length, maxSpend: "0.005", sessionId: `bench-${sc}-${values.tag}`.slice(0, 100) });
  const conditionsHash = hashConditions(conditions);
  const sectionTexts = Object.fromEntries(sections.map((s) => [s.name, s.text]));
  for (let idx = 0; idx < sections.length; idx++) {
    const nowMs = Date.now();
    const g = serve(sc, idx, nowMs, conditions.presence.maxAgeSeconds);
    const bad = sc !== "honest" && !(sc.startsWith("plausible") && g.change === null);
    const evidence: TickEvidence = {
      sessionId: conditions.sessionId, tick: idx + 1, timestamp: new Date(g.ts).toISOString(), sectionName: sections[idx]!.name,
      sourceHash: sections[idx]!.sourceHash, outputHash: sha256Hex(g.output), conditionsHash, output: g.output,
    };
    const input: VerifyInput = { conditions, expected: { sessionId: conditions.sessionId, lastTick: idx, conditionsHash }, sectionTexts, evidence, payment: { txHash: null, amount: "0.001", network: conditions.network } };
    for (const vf of verifiers) {
      const t0 = Date.now();
      let v: TickVerdict;
      try {
        v = vf === "local"
          ? await verifyTick(input, { serv, onCost })
          : await graphVerifyTick(input, { transport: graphTransport(key), graphId, onCost });
      } catch (err) {
        console.error(`${vf} ${sc} ${idx + 1}: threw ${String(err)}`);
        continue;
      }
      const quoteValid = v.quote === null ? null : checkQuote(v.quote, g.output, sections[idx]!.text).ok;
      const row = {
        verifier: vf, scenario: sc, section: sections[idx]!.name, tick: idx + 1, bad, change: g.change, output: g.output,
        verdict: v.verdict, decidedBy: v.decidedBy, decidedByStep: v.graph?.decidedByStep ?? null, quote: v.quote, quoteValid, reason: v.reason,
        latencyMs: Date.now() - t0, servUsd: v.cost.servUsd ?? 0, graphTokens: v.cost.graphTokens ?? 0,
        runId: v.graph?.runId ?? null, route: v.graph?.route ?? null, stepsRun: v.graph?.stepsRun ?? [],
      };
      rows.push(row);
      appendFileSync(rowsFile, JSON.stringify(row) + "\n");
      console.log(`${vf.padEnd(5)} ${sc.padEnd(24)} ${sections[idx]!.name.padEnd(9)} bad=${bad ? "Y" : "n"} -> ${v.verdict.padEnd(6)} ${v.decidedBy}${v.graph?.decidedByStep ? `/${v.graph.decidedByStep}` : ""} ${row.latencyMs} ms ${row.runId ?? ""}`);
    }
  }
}
console.log(`rows: ${rowsFile}`);
