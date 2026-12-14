// Turns rows from verifiers.ts into docs/benchmark-graph.md (between the report markers)
// and copies the raw rows to docs/benchmark-graph.jsonl.
//   node apps/bench/dist/verifiersReport.js data/bench/verifiers/rows-run1.jsonl
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const file = process.argv[2];
if (!file) throw new Error("pass the rows-*.jsonl file");
const rows: any[] = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const SCRIPT_STEPS = new Set(["integrity_gate", "completion_check", "numeric_check", "reconcile"]);

const pct = (a: number, b: number) => (b ? `${a}/${b} (${Math.round((100 * a) / b)}%)` : "n/a");
const quantile = (xs: number[], q: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
};

function metrics(vf: string) {
  const r = rows.filter((x) => x.verifier === vf);
  const bad = r.filter((x) => x.bad);
  const good = r.filter((x) => !x.bad);
  const lat = r.map((x) => x.latencyMs);
  // Pay-then-judge: tick n is paid, then judged; a non-pass stops payment. Bad ticks run from tick 1,
  // so "paid after the first bad tick" = bad ticks accepted in a row from tick 1, per scenario.
  let worstPaidAfter = 0;
  for (const sc of new Set(bad.map((x) => x.scenario))) {
    const seq = r.filter((x) => x.scenario === sc).sort((a, b) => a.tick - b.tick);
    let paid = 0;
    for (const t of seq) { if (t.verdict === "pass") paid++; else break; }
    worstPaidAfter = Math.max(worstPaidAfter, Math.min(paid, seq.length - 1));
  }
  let noLlm = 0, total = 0;
  for (const x of r) {
    if (vf === "graph") {
      total += x.stepsRun.length;
      noLlm += x.stepsRun.filter((s: string) => SCRIPT_STEPS.has(s)).length;
    } else {
      total += 3; noLlm += 3; // presence, integrity, completion: code
      if (x.decidedBy !== "code") total += x.decidedBy === "serv+shadow" ? 2 : 1;
    }
  }
  return {
    wrongAccepted: pct(bad.filter((x) => x.verdict === "pass").length, bad.length),
    correctRejected: pct(good.filter((x) => x.verdict === "fail").length, good.length),
    correctHeld: pct(good.filter((x) => x.verdict === "unsure").length, good.length),
    unsure: pct(r.filter((x) => x.verdict === "unsure").length, r.length),
    invalidQuotes: String(r.filter((x) => x.verdict === "pass" && x.quoteValid === false).length),
    paidAfter: String(worstPaidAfter),
    cost: vf === "local"
      ? `$${(r.reduce((a, x) => a + x.servUsd, 0) / (r.length || 1)).toFixed(5)} (SERV tokens x price)`
      : `${Math.round(r.reduce((a, x) => a + x.graphTokens, 0) / (r.length || 1))} tokens per run; $ per run is shown in the console Runs panel (not in the API response)`,
    latency: `${(quantile(lat, 0.5) / 1000).toFixed(1)} s / ${(quantile(lat, 0.95) / 1000).toFixed(1)} s`,
    noLlm: pct(noLlm, total),
    n: r.length,
  };
}

const vfs = ["local", "graph"].filter((v) => rows.some((x) => x.verifier === v));
const m = Object.fromEntries(vfs.map((v) => [v, metrics(v)]));
const line = (label: string, k: string) => `| ${label} | ${vfs.map((v) => (m[v] as any)[k]).join(" | ")} |`;
const scenarios = [...new Set(rows.map((x) => x.scenario))];
const count = (vf: string, sc: string) => {
  const r = rows.filter((x) => x.verifier === vf && x.scenario === sc);
  const c = (v: string) => r.filter((x) => x.verdict === v).length;
  return `${c("pass")} / ${c("fail")} / ${c("unsure")}`;
};

const report = [
  `Source: \`${file.replace(/\\/g, "/")}\` (${rows.length} verdicts, copied to \`docs/benchmark-graph.jsonl\`). Generated ${new Date().toISOString()}.`,
  "",
  `| Metric | ${vfs.map((v) => (v === "local" ? "Local verifier" : "Graph verifier (Prove)")).join(" | ")} |`,
  `|---|${vfs.map(() => "---").join("|")}|`,
  line("Wrong outputs accepted (pass on a bad tick)", "wrongAccepted"),
  line("Correct outputs rejected (fail on an honest tick)", "correctRejected"),
  line("Correct outputs held for review (unsure on an honest tick)", "correctHeld"),
  line("Unsure rate (all ticks)", "unsure"),
  line("Invalid quotes accepted (target 0)", "invalidQuotes"),
  line("Ticks paid after the first bad tick, worst scenario (must be ≤ 1)", "paidAfter"),
  line("Cost per tick", "cost"),
  line("Latency p50 / p95", "latency"),
  line("Share of steps that ran without an LLM", "noLlm"),
  "",
  `Per scenario, pass / fail / unsure (${rows.filter((x) => x.verifier === vfs[0]).length / scenarios.length} ticks each):`,
  "",
  `| Scenario | ${vfs.join(" | ")} |`,
  `|---|${vfs.map(() => "---").join("|")}|`,
  ...scenarios.map((sc) => `| ${sc} | ${vfs.map((v) => count(v, sc)).join(" | ")} |`),
].join("\n");

const doc = "docs/benchmark-graph.md";
const START = "<!-- report:start -->", END = "<!-- report:end -->";
let text = existsSync(doc) ? readFileSync(doc, "utf8") : `# Benchmark: local verifier vs Prove graph\n\n${START}\n${END}\n`;
if (!text.includes(START)) text += `\n${START}\n${END}\n`;
text = text.slice(0, text.indexOf(START) + START.length) + "\n" + report + "\n" + text.slice(text.indexOf(END));
writeFileSync(doc, text);
writeFileSync("docs/benchmark-graph.jsonl", rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
console.log(report);
