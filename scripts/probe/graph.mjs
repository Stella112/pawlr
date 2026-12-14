// Phase 1 probe: one real run of a Graph Sharding graph, called from code.
// Run: node --env-file=.env scripts/probe/graph.mjs <gr_id> [input.json]
//
// Request shape from console.openserv.ai/graphs/docs §03 (docs/integration-notes.md §6):
// POST /v1/responses, same API key as SERV, the graph's gr_ id as `model`,
// the run input in `instructions`, no streaming, no text.format (the graph's schema applies).
// The run ID comes back in the `x-openserv-request-id` header (§04).
// Saves status, headers, body and latency as a fixture. Never prints or saves the API key.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const BASE = process.env.SERV_BASE_URL || "https://inference-api.openserv.ai/v1";
const KEY = process.env.SERV_API_KEY;
const graphId = process.argv[2] || process.env.PAWLR_PROVE_GRAPH_ID;
const inputPath = process.argv[3] || join("packages", "verifier", "graphs", "prove.input.example.json");
if (!KEY) throw new Error("SERV_API_KEY missing from .env");
if (!graphId || !graphId.startsWith("gr_")) throw new Error("pass the graph's gr_ id (argument or PAWLR_PROVE_GRAPH_ID)");

// Output-token cap: the 402 billing_error names max tokens as the way to lower the reserved ceiling.
const MAX_OUT = Number(process.env.GRAPH_MAX_OUTPUT_TOKENS || 2000);
const input = JSON.parse(readFileSync(inputPath, "utf8"));
const OUT_DIR = join("packages", "verifier", "test", "fixtures", "graph");
mkdirSync(OUT_DIR, { recursive: true });

async function call(label, body) {
  const t0 = Date.now();
  const res = await fetch(`${BASE}/responses`, {
    method: "POST",
    headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const latencyMs = Date.now() - t0;
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = null; }
  const headers = Object.fromEntries([...res.headers.entries()].filter(([k]) => !/cookie|authorization/i.test(k)));
  const record = { label, capturedAt: new Date().toISOString(), graphId, request: body, status: res.status, latencyMs, runId: res.headers.get("x-openserv-request-id"), headers, body: json ?? text };
  const file = join(OUT_DIR, `${label}.json`);
  writeFileSync(file, JSON.stringify(record, null, 2));
  console.log(`${label}: HTTP ${res.status}, ${latencyMs} ms, run ${record.runId ?? "(no x-openserv-request-id)"} -> ${file}`);
  return record;
}

// Documented shape: input in `instructions`, nothing else.
const g1 = await call(process.env.GRAPH_LABEL || `probe_${graphId}_${Date.now()}`, { model: graphId, instructions: JSON.stringify(input), max_output_tokens: MAX_OUT });
if (g1.status === 400) {
  // Only if the endpoint insists on `input`: the docs say user messages are ignored, so a placeholder is harmless.
  await call("g2_prove_with_placeholder_input", { model: graphId, instructions: JSON.stringify(input), max_output_tokens: MAX_OUT, input: "Run the graph on the input in the instructions." });
}
const b = g1.body;
const out = typeof b === "object" && b ? (b.output_text ?? b.output?.flatMap((o) => o.content ?? []).map((c) => c.text).join("")) : null;
if (out) console.log("answer:", out.slice(0, 1500));
else console.log("body:", JSON.stringify(b).slice(0, 1500));
