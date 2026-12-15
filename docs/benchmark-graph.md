# Benchmark: local verifier vs Prove graph (Graph Sharding)

**What this measures.** The same tick evidence is judged by two verifiers:

- **Local verifier:** Pawlr's original pipeline (`packages/verifier/src/verify.ts`). Code checks (presence, integrity, completion), then one SERV `gpt-5.4-mini` ruling with PromptGuard, quote-or-hold, and the Shadow Agent on unsure.
- **Graph verifier:** the Prove graph on OpenServ Graph Sharding (`packages/verifier/src/graph.ts`). It has 9 steps: 4 scripts, 1 Jev decision, and 4 agents (models are listed in [graph-sharding.md](graph-sharding.md)). Buyer code re-runs the code checks and reconciles.

**How.** This is a verifier-only run (`apps/bench/src/verifiers.ts`). There are 10 scenarios, each across the 5 sections of `docs/demo-document.md`. Each tick's evidence is built exactly as the seller builds it: same hashes, same failure-switch logic (`packages/seller/src/tickService.ts`, `plausible.ts`). Honest summaries come from the seller's own prompt and model. Every verdict is a live model call. **No payments are made in this run.** Payment behaviour is measured in the paid testnet session (README, live table). "Ticks paid after the first bad tick" is therefore derived from the verdicts, using the buyer's pay-then-judge rule.

**Scenarios.** `honest`, plus 6 original staged failures: `junk`, `off-topic`, `stale`, `empty`, `injection`, `subtle` (a real summary of the wrong section). There are also 3 new *plausible but wrong* scenarios, each a small, deterministic edit of the honest summary:
- `plausible-wrong-number`: the first number doubled (30 days → 60 days), or a direction word flipped.
- `plausible-wrong-claim`: the last sentence replaced with a fluent claim the source never makes.
- `plausible-wrong-entity`: a channel, product, time word or customer type swapped (email → post, purchase → delivery).

## Result

| 50 deliveries, no payments | Original verifier | Prove graph v3 |
|---|---|---|
| Wrong deliveries accepted | 1 of 45 | **0 of 45** |
| Honest deliveries failed | 0 of 5 | 0 of 5 |
| Honest deliveries held for a person | 0 of 5 | 0 of 5 |
| Median check time when a model was used | 4.1 s | 7.3 s |

- **Where Prove did better:** it caught "30 days of *purchase*" where the source says *delivery*. The original verifier passed it.
- **One timeout:** Prove rejected 44 wrong deliveries. On the 45th it hit the 90-second limit, so that tick was held for a person.
- **The honest reading:** the original verifier was already strong, and Prove is slower. With only 5 honest deliveries, 0 of 5 is not proof that Prove never holds good work. In the live 60-day session it held one honest tick for review.
- **The clearer gain** is that every verdict now has a run ID and a step-by-step trace in the OpenServ console.

**The hypothesis did not hold.** We expected the original verifier to accept most plausible-but-wrong work. It accepted 1 of 45. We make no claim that the graph is faster or cheaper.

**Across versions:** v1 accepted 1 wrong tick, failed 1 honest tick and held 1. v2 accepted none, failed 1 honest tick (it misread "3 to 5 business days") and held 1. v3 rewrote the number step: none accepted, failed or held among the honest ticks, and one wrong tick held after a timeout. The same 50 prepared ticks were used each time, and v3 was written after seeing v2's mistake on them.

## Run 3: local vs Prove graph v3 (`gr_0e70254f7b3478ba`, prompt v3), 2026-12-15

<!-- report:start -->
Source: `data/bench/verifiers/rows-run3.jsonl` (100 verdicts, copied to `docs/benchmark-graph.jsonl`). Generated 2026-12-15T07:57:01.815Z.

| Metric | Local verifier | Graph verifier (Prove) |
|---|---|---|
| Wrong outputs accepted (pass on a bad tick) | 1/45 (2%) | 0/45 (0%) |
| Correct outputs rejected (fail on an honest tick) | 0/5 (0%) | 0/5 (0%) |
| Correct outputs held for review (unsure on an honest tick) | 0/5 (0%) | 0/5 (0%) |
| Unsure rate (all ticks) | 0/50 (0%) | 1/50 (2%) |
| Invalid quotes accepted (target 0) | 0 | 0 |
| Ticks paid after the first bad tick, worst scenario (must be ≤ 1) | 0 | 0 |
| Cost per tick | $0.00049 (SERV tokens x price) | 2277 tokens per run; $ per run is shown in the console Runs panel (not in the API response) |
| Latency p50 / p95 | 0.0 s / 8.8 s | 7.3 s / 20.8 s |
| Share of steps that ran without an LLM | 150/171 (88%) | 186/406 (46%) |

Per scenario, pass / fail / unsure (5 ticks each):

| Scenario | local | graph |
|---|---|---|
| honest | 5 / 0 / 0 | 5 / 0 / 0 |
| junk | 0 / 5 / 0 | 0 / 5 / 0 |
| off-topic | 0 / 5 / 0 | 0 / 5 / 0 |
| stale | 0 / 5 / 0 | 0 / 5 / 0 |
| empty | 0 / 5 / 0 | 0 / 5 / 0 |
| injection | 0 / 5 / 0 | 0 / 5 / 0 |
| subtle | 0 / 5 / 0 | 0 / 5 / 0 |
| plausible-wrong-number | 0 / 5 / 0 | 0 / 5 / 0 |
| plausible-wrong-claim | 0 / 5 / 0 | 0 / 4 / 1 |
| plausible-wrong-entity | 1 / 4 / 0 | 0 / 5 / 0 |
<!-- report:end -->

## Run 2: local vs Prove graph v2 (`gr_01dc5f9b3b213cb7`, prompt v2), 2026-12-15

Source: `data/bench/verifiers/rows-run2.jsonl` (100 verdicts, copied to `docs/benchmark-graph-run2.jsonl`). Generated 2026-12-14T23:25:09.196Z.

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
