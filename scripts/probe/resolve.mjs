// One real run of the Resolve graph from code (console.openserv.ai/graphs/docs §03).
// Run: node --env-file=.env scripts/probe/resolve.mjs
// Sample dispute: tick 3 of a session, Returns section, the seller wrote "60 days" (source: 30).
// Saves the response as a fixture. Never prints or saves the API key.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sha256Hex } from "../../packages/protocol/dist/index.js";
import { buildResolveInput, graphTransport } from "../../packages/verifier/dist/index.js";

const key = process.env.SERV_API_KEY?.trim();
const graphId = (process.argv[2] || process.env.PAWLR_RESOLVE_GRAPH_ID || "").trim();
if (!key) throw new Error("SERV_API_KEY missing");
if (!graphId.startsWith("gr_")) throw new Error("PAWLR_RESOLVE_GRAPH_ID missing");

const SECTION = "Customers return physical items by post within 30 days of delivery. Returned items must be unused and in their original packaging, and return postage is free for faulty items.";
const OUTPUT = "Customers can return physical items by post within 60 days of delivery. Returned items must be unused and in their original packaging. Return postage is free for faulty items.";
const conditions = {
  version: "pawlr/1", sessionId: "probe-resolve-1", task: "Summarise each section of the supplied document",
  seller: { payTo: "0x803376Fb273cBC5B5dceb74741f47EF595699d8E", endpoint: "https://pawlr.vercel.app/tick" }, network: "eip155:2368",
  asset: "0x00896b48a72646391502c034d7147ab13414c966", pricePerTick: "0.001", maxTicks: 5, maxSpend: "0.005",
  presence: { maxAgeSeconds: 300 }, completion: { minSentences: 1, maxSentences: 3, minKeyTerms: 3 },
  relevance: { rule: "The output must summarise the named section only, using only that section's text, and contain only the summary." },
  document: { sections: [{ name: "Returns", sourceHash: sha256Hex(SECTION) }] },
};
const conditionsHash = sha256Hex("probe-conditions");
const evidence = { sessionId: conditions.sessionId, tick: 3, timestamp: new Date().toISOString(), sectionName: "Returns", sourceHash: sha256Hex(SECTION), outputHash: sha256Hex(OUTPUT), conditionsHash, output: OUTPUT };
const v = (tick, verdict, extra = {}) => ({ sessionId: conditions.sessionId, tick, verdict, decidedBy: "graph", quote: null, reason: "passed", checks: {}, payment: { txHash: `0x${String(tick).repeat(64)}`, amount: "0.001", network: "eip155:2368" }, cost: {}, promptVersion: "graph:prove-v1", latencyMs: 1, createdAt: "", ...extra });
const verdicts = [
  v(1, "pass"), v(2, "pass"),
  v(3, "fail", { reason: "numeric_check: Numeric mismatch detected.", quote: "Customers return physical items by post within 30 days of delivery.",
    graph: { graphId: "gr_prove", runId: "b28dda6f-7ab7-4557-9027-1bb6c4c49912", route: "deep", stepsRun: [], decidedByStep: "numeric_check", latencyMs: 1,
      mismatches: [{ claim: "Customers can return physical items by post within 60 days of delivery.", source_sentence: "Customers return physical items by post within 30 days of delivery." }] } }),
];
const input = buildResolveInput({ conditions, conditionsHash, tick: 3, verdicts, sectionText: SECTION, evidence, sellerAdded: [{ note: "Our summary used the 60-day window from last year's holiday returns policy." }], expectedAmount: () => "0.001" });

const raw = await graphTransport(key)({ model: graphId, instructions: JSON.stringify(input), max_output_tokens: 3000 });
const dir = join("packages", "verifier", "test", "fixtures", "graph");
mkdirSync(dir, { recursive: true });
const file = join(dir, `resolve_probe_${Date.now()}.json`);
writeFileSync(file, JSON.stringify({ capturedAt: new Date().toISOString(), graphId, request: { model: graphId, instructions: JSON.stringify(input) }, status: raw.status, runId: raw.runId, latencyMs: raw.latencyMs, body: raw.body, error: raw.error }, null, 2));
console.log(`HTTP ${raw.status}, ${raw.latencyMs} ms, run ${raw.runId} -> ${file}`);
console.log(typeof raw.body === "object" && raw.body?.output_text ? raw.body.output_text.slice(0, 3000) : JSON.stringify(raw.body).slice(0, 800));
