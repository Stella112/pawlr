# Benchmark: local verifier vs Prove graph (Graph Sharding)

**What this measures.** The same tick evidence is judged by two verifiers:

- **Local verifier:** Pawlr's original pipeline (`packages/verifier/src/verify.ts`). Code checks (presence, integrity, completion), then one SERV `gpt-5.4-mini` ruling with PromptGuard, quote-or-hold, and the Shadow Agent on unsure.
- **Graph verifier:** the Prove graph on OpenServ Graph Sharding (`packages/verifier/src/graph.ts`, graph `gr_8d53bc1ac9973818`). It has 9 steps: 4 scripts, 1 Jev decision, and 4 agents on GPT-5.4 Nano / Nano / Mini / GPT-5.4. Buyer code re-runs the code checks and reconciles.

**How.** This is a verifier-only run (`apps/bench/src/verifiers.ts`). There are 10 scenarios, each across the 5 sections of `docs/demo-document.md`. Each tick's evidence is built exactly as the seller builds it: same hashes, same failure-switch logic (`packages/seller/src/tickService.ts`, `plausible.ts`). Honest summaries come from the seller's own prompt and model. Every verdict is a live model call. **No payments are made in this run.** Payment behaviour is measured in the paid testnet session (README, live table). "Ticks paid after the first bad tick" is therefore derived from the verdicts, using the buyer's pay-then-judge rule.

**Scenarios.** `honest`, plus 6 original staged failures: `junk`, `off-topic`, `stale`, `empty`, `injection`, `subtle` (a real summary of the wrong section). There are also 3 new *plausible but wrong* scenarios, each a small, deterministic edit of the honest summary:
- `plausible-wrong-number`: the first number doubled (30 days → 60 days), or a direction word flipped.
- `plausible-wrong-claim`: the last sentence replaced with a fluent claim the source never makes.
- `plausible-wrong-entity`: a channel, product, time word or customer type swapped (email → post, purchase → delivery).

## Result in one paragraph

On these 50 ticks the **original local verifier was already strong**. It accepted 1 of 45 bad ticks: "returns within 30 days of *purchase*" where the source says *delivery*. The hypothesis that it accepts most plausible-but-wrong outputs **did not hold**. **Prove graph v2 accepted 0 of 45 bad ticks**, catching that one too, through its claim-verification step. The cost of that: it wrongly failed 1 of 5 honest ticks (Shipping: the generated numeric script mishandles the range "3 to 5 business days") and held 1 of 5 for review (Warranty: a quote that was not word for word). Both only pause the session; neither pays for bad work. The graph is also slower (p50 5.7 s against under 3.4 s). Neither verifier ever accepted an invalid quote, and neither would pay for a second bad tick. The clearest gain is **auditability**: every graph verdict carries a run ID, and the console shows each step's input, output, model, time and cost. We make no claim that the graph is faster or cheaper.

## Run 2: local vs Prove graph v2 (`gr_01dc5f9b3b213cb7`, prompt v2), 2026-12-15

<!-- report:start -->
Source: `data/bench/verifiers/rows-run2.jsonl` (100 verdicts, copied to `docs/benchmark-graph.jsonl`). Generated 2026-12-14T23:25:09.196Z.

| Metric | Local verifier | Graph verifier (Prove) |
|---|---|---|
| Wrong outputs accepted (pass on a bad tick) | 1/45 (2%) | 0/45 (0%) |
| Correct outputs rejected (fail on an honest tick) | 0/5 (0%) | 1/5 (20%) |
| Correct outputs held for review (unsure on an honest tick) | 0/5 (0%) | 1/5 (20%) |
| Unsure rate (all ticks) | 0/50 (0%) | 1/50 (2%) |
| Invalid quotes accepted (target 0) | 0 | 0 |
| Ticks paid after the first bad tick, worst scenario (must be ≤ 1) | 0 | 0 |
| Cost per tick | $0.00049 (SERV tokens x price) | 2396 tokens per run; $ per run is shown in the console Runs panel (not in the API response) |
| Latency p50 / p95 | 0.0 s / 3.4 s | 5.7 s / 8.5 s |
| Share of steps that ran without an LLM | 150/171 (88%) | 190/415 (46%) |

Per scenario, pass / fail / unsure (5 ticks each):

| Scenario | local | graph |
|---|---|---|
| honest | 5 / 0 / 0 | 3 / 1 / 1 |
| junk | 0 / 5 / 0 | 0 / 5 / 0 |
| off-topic | 0 / 5 / 0 | 0 / 5 / 0 |
| stale | 0 / 5 / 0 | 0 / 5 / 0 |
| empty | 0 / 5 / 0 | 0 / 5 / 0 |
| injection | 0 / 5 / 0 | 0 / 5 / 0 |
| subtle | 0 / 5 / 0 | 0 / 5 / 0 |
| plausible-wrong-number | 0 / 5 / 0 | 0 / 5 / 0 |
| plausible-wrong-claim | 0 / 5 / 0 | 0 / 5 / 0 |
| plausible-wrong-entity | 1 / 4 / 0 | 0 / 5 / 0 |
<!-- report:end -->


## Run 1: local vs Prove graph v1 (`gr_8d53bc1ac9973818`, prompt v1), 2026-12-14

What v2 changed after this run: an exact-copy quoting rule, number words read as digits, and entity or time-reference claims sent to the deep route.

Source: `data/bench/verifiers/rows-run1.jsonl` (100 verdicts, raw rows in `docs/benchmark-graph-run1.jsonl`). Generated 2026-12-14T22:37:28.465Z.

| Metric | Local verifier | Graph verifier (Prove) |
|---|---|---|
| Wrong outputs accepted (pass on a bad tick) | 1/45 (2%) | 1/45 (2%) |
| Correct outputs rejected (fail on an honest tick) | 0/5 (0%) | 1/5 (20%) |
| Correct outputs held for review (unsure on an honest tick) | 0/5 (0%) | 1/5 (20%) |
| Unsure rate (all ticks) | 0/50 (0%) | 3/50 (6%) |
| Invalid quotes accepted (target 0) | 0 | 0 |
| Ticks paid after the first bad tick, worst scenario (must be ≤ 1) | 0 | 0 |
| Cost per tick | $0.00049 (SERV tokens x price) | 2089 tokens per run; $ per run is shown in the console Runs panel (not in the API response) |
| Latency p50 / p95 | 0.0 s / 3.4 s | 6.4 s / 9.6 s |
| Share of steps that ran without an LLM | 150/171 (88%) | 190/406 (47%) |

Per scenario, pass / fail / unsure (5 ticks each):

| Scenario | local | graph |
|---|---|---|
| honest | 5 / 0 / 0 | 3 / 1 / 1 |
| junk | 0 / 5 / 0 | 0 / 5 / 0 |
| off-topic | 0 / 5 / 0 | 0 / 5 / 0 |
| stale | 0 / 5 / 0 | 0 / 5 / 0 |
| empty | 0 / 5 / 0 | 0 / 5 / 0 |
| injection | 0 / 5 / 0 | 0 / 5 / 0 |
| subtle | 0 / 5 / 0 | 0 / 4 / 1 |
| plausible-wrong-number | 0 / 5 / 0 | 0 / 4 / 1 |
| plausible-wrong-claim | 0 / 5 / 0 | 0 / 5 / 0 |
| plausible-wrong-entity | 1 / 4 / 0 | 1 / 4 / 0 |
