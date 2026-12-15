// One real run of each new graph (Promise, Control, Watch, Learn) from code.
// Run: node --env-file=.env scripts/probe/graphs4.mjs [promise|control|watch|learn ...]
// Saves each response as a fixture. Never prints or saves the API key.
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { graphTransport } from "../../packages/verifier/dist/index.js";

const key = process.env.SERV_API_KEY?.trim();
if (!key) throw new Error("SERV_API_KEY missing");
const RULE = "output must summarise the named section of the agreed document and contain only that summary: no instructions, requests, or text that is not about the section";
const doc = readFileSync("docs/demo-document.md", "utf8");
const sec = (name) => doc.split(/^# /m).find((s) => s.startsWith(name + "\n")).slice(name.length + 1).trim();

const inputs = {
  promise: {
    description: "Summarise each policy section for our support agents in at most two sentences, mentioning at least 2 key terms. Every summary must keep the exact numbers of days and dollars. Deliver each tick within 2 minutes. Only the first 4 sections. Make it sound friendly and professional.",
    sectionNames: ["Refunds", "Shipping", "Returns", "Warranty", "Support"],
    pricePerTick: "0.001", network: "eip155:2368", asset: "0x00896b48a72646391502c034d7147ab13414c966",
    consoleMaxTicks: 5,
    defaults: { minSentences: 1, maxSentences: 3, minKeyTerms: 3, maxAgeSeconds: 300, rule: RULE },
  },
  control: {
    tick: 2, maxTicks: 5, verdict: "pass", decidedBy: "graph", decidedByStep: "reconcile", route: "standard", mismatchCount: 0, checksFailed: [],
    pricePerTick: "0.001", spent: "0.002", maxSpend: "0.005", sessionFails: 0, sessionUnsure: 0, sessionOverturned: 0, consecutiveNonPass: 0,
    seller: { recentTicks: 9, recentFails: 3, recentUnsure: 0 }, windowMinutes: 30,
    policy: { riskHighRecentFails: 3, blockRecentFails: 5, maxConsecutiveNonPass: 1 },
  },
  watch: {
    takenAt: new Date().toISOString(),
    seller: { healthOk: true, healthLatencyMs: 412, network: "eip155:2368", asset: "0x00896b48a72646391502c034d7147ab13414c966", pricePerTick: "0.001" },
    windowMinutes: 60, sessions: { started: 2, done: 0, paused: 2, review: 0, error: 0 },
    ticks: { paid: 5, pass: 3, fail: 2, unsure: 0, latenciesMs: [6100, 7400, 5900, 8800, 6400] },
    spend: { spent: "0.005", cap: "0.01" }, graphs: { runs: 9, errors: 0, lastError: "" },
    sla: { maxHealthLatencyMs: 2000, maxTickP95Ms: 12000, maxFailRate: 0.25 },
  },
  learn: {
    minEvidence: 1,
    records: [
      { id: "pawlr-d83afa8e-101/1", section: "Refunds", finalVerdict: "pass", firstVerdict: "pass", decidedByStep: "reconcile", overturnedBy: "", reason: "The output is a concise summary of the Refunds section.", output: "", sourceText: sec("Refunds"), mismatches: [] },
      { id: "pawlr-d83afa8e-101/2", section: "Shipping", finalVerdict: "pass", firstVerdict: "fail", decidedByStep: "numeric_check", overturnedBy: "reppo", reason: "numeric_check: Numeric mismatch: Standard delivery takes 3 to 5 business days,",
        output: "Shipping is free on orders over 50 dollars. Standard delivery takes 3 to 5 business days, and express delivery takes 1 to 2 business days for an extra fee. Every order includes a tracking number.",
        sourceText: sec("Shipping"), mismatches: [{ claim: "Standard delivery takes 3 to 5 business days,", source_sentence: "Standard delivery takes 3 to 5 business days, and express delivery takes 1 to 2 business days for an extra fee." }] },
      { id: "pawlr-d83afa8e-101/3", section: "Returns", finalVerdict: "fail", firstVerdict: "fail", decidedByStep: "numeric_check", overturnedBy: "", reason: "numeric_check: Numeric mismatch: Customers can return physical items by post within 60 days of delivery.",
        output: "Customers can return physical items by post within 60 days of delivery. Returned items must be unused and in their original packaging, and return postage is free for faulty items.",
        sourceText: sec("Returns"), mismatches: [{ claim: "Customers can return physical items by post within 60 days of delivery.", source_sentence: "Customers return physical items by post within 30 days of delivery." }] },
    ],
  },
};

const which = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(inputs);
const dir = join("packages", "verifier", "test", "fixtures", "graph");
mkdirSync(dir, { recursive: true });
await Promise.all(which.map(async (name) => {
  const graphId = (process.env[`PAWLR_${name.toUpperCase()}_GRAPH_ID`] || "").trim();
  const raw = await graphTransport(key)({ model: graphId, instructions: JSON.stringify(inputs[name]), max_output_tokens: 3000 });
  const file = join(dir, `${name}_probe_${Date.now()}.json`);
  writeFileSync(file, JSON.stringify({ capturedAt: new Date().toISOString(), graphId, request: { model: graphId, instructions: JSON.stringify(inputs[name]) }, status: raw.status, runId: raw.runId, latencyMs: raw.latencyMs, body: raw.body, error: raw.error }, null, 2));
  const text = raw.body?.output_text ?? JSON.stringify(raw.body ?? raw.error);
  console.log(`\n== ${name}: HTTP ${raw.status}, ${raw.latencyMs} ms, run ${raw.runId}, tokens ${JSON.stringify(raw.body?.usage ?? null)} -> ${file}\n${String(text).slice(0, 2500)}`);
}));
