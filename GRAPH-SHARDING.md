# Pawlr × Graph Sharding: Expansion Round Build Instructions for Claude Code (v2: Assurance Protocol)

> **How to use this file.** Put it in the root of the existing Pawlr repo (`github.com/Stella112/pawlr`) next to `CLAUDE.md`. Start Claude Code with:
> *"Read CLAUDE.md and GRAPH-SHARDING.md in full. Create the branch `graph-sharding`. Do Phase 0 only and give me the Phase 0 report. Do not write feature code yet."*
>
> **This file overrides CLAUDE.md wherever they conflict.** CLAUDE.md's hard rules (no hallucination, money and secrets, honesty, working style) still apply in full.

---

## 1. Context

- **Pawlr** won the Kite track of SERV Hackathon 02. It is built and public at `github.com/Stella112/pawlr`. The README reports passing tests, real Kite testnet x402 payments, a 7-scenario failure benchmark and a live console. **Verify all of these in Phase 0. Do not trust this file's description over the code.**
- **The Expansion Round** ("Same submission. Now with Graph Sharding.") is open to Hackathon 02 submitters. 10 winners, $100 each in $SERV. The deadline is reportedly **15 December 2026**, which is not confirmed on the official page, so **ask Maris for the exact deadline in Phase 0**.
- **Judging criteria:**
  1. Graph Sharding runs the **main operations** of the build. There is a **bonus for combining more than one graph**.
  2. **How well the workflow is split:** code where possible, decisions and agents with the right model for each step.
  3. How clearly the X post explains Graph Sharding and how it was used. The post must show **the console and the graph submission**.
- **Node types** (from the official page): **SCRIPT** (code, no model), **DECISION** (the JEV decision model, for structured classification) and **AGENT** (an LLM; each agent can use its own model). Maris has **beta access through console.openserv.ai**.

## 2. Same repo, same product

- Work in the **same repository** on a new branch **`graph-sharding`**. Merge to `main` only when Maris says so.
- **Do not rebuild Pawlr.** Do not change the seller, the Kite payment flow, the ledger, the idempotency logic, the spend caps or the existing tests, beyond what this file requires.
- **Every existing test stays green.** Report the count before and after each phase.

## 3. The vision, and the one rule that keeps it honest

**Pawlr: the trust layer between AI agents and the services they pay.** Payments prove money moved. Pawlr proves the work was delivered and correct, decides whether payment should continue, and handles disputes.

The full architecture has six graphs: **Promise, Prove, Control, Resolve, Watch, Learn.** They are built in priority order (section 4). Maris wants the bigger version, so build as many as time allows, **in order**.

**The one rule: Built vs Roadmap.**
- A graph is **Built** only if it has at least one **real run, with a run ID, a console screenshot and a recorded trace**.
- Everything else goes under **Roadmap** in the README, docs and X thread, and is described as planned. Never describe a roadmap item as working. Never fabricate a run, a trace or a result.

**The product improvement:** today Pawlr checks that delivery is present, intact, complete and *relevant*. It can still be fooled by **convincing but wrong work** (the source says "revenue fell 15%", the seller writes "revenue increased 15%"). Graph Sharding takes over catching that. **The hypothesis must be tested, not assumed.** Phase 2 first measures whether the *current* verifier accepts such output. Report the honest result whatever it is.

## 4. The graphs, in build order

### Graph A: PROVE (must ship; the main operation)

Runs once per paid tick. Independent checks run **in parallel branches** if the console supports parallel branches. **Confirm this in Phase 0/1. If it does not, build the same graph sequentially and say so plainly.**

| Stage | Node | Type | Model (confirm availability in Phase 0) | Work |
|---|---|---|---|---|
| 1 (gate) | Evidence integrity | SCRIPT | none | Session, tick number, timestamp freshness, conditions hash, source and output hashes. A failure here stops everything. |
| 2 (parallel) | Completion | SCRIPT | none | Sentence count, key terms, required fields |
| 2 (parallel) | Injection screen | AGENT | small (e.g. `gpt-5.4-nano`) plus `serv_prompt_guard` if usable in graphs | Flag instructions hidden in seller output |
| 2 (parallel) | Claim extraction | AGENT | small/mid (e.g. `gpt-5.4-mini`) | List each factual assertion as structured JSON: text, number, unit, direction (up/down/same), entity |
| 2 (parallel) | Relevance | AGENT | `gpt-5.4-mini` | The existing structured ruling (verdict, quote, reason) |
| 3 | Numeric check | SCRIPT | none | Compare every number, percentage, date and direction word in the claims against the buyer's own section text. Any mismatch is `fail`, with the claim and source line quoted |
| 3 | Risk routing | DECISION | JEV (`jev-latest`, if that is the graph model ID) | From structured fields only (stage 1-2 results, output length, numbers present, tick price, spend so far), choose `standard` or `deep` |
| 4 (deep path only) | Claim verification | AGENT | larger (e.g. `gpt-5.4`) | For non-numeric claims: supported, contradicted or not found in the source, each with an exact source quote |
| 5 | Reconcile and final verification | SCRIPT | none | Hard code failures always win. Disagreement between branches, schema errors or missing quotes become `unsure`. Every quote must appear word for word. Never decided by majority vote |

**Rules:**
- Payment authorization stays in deterministic buyer code, outside this graph. The buyer reads the verdict and applies `pass` (pay next tick), `fail` (pause) or `unsure` (review), plus the spend caps.
- JEV routing may choose *how deep* to verify. It may **never skip** integrity, completion, injection screen, numeric check or reconcile, and never override a failed script check.
- A graph error, timeout, refusal or unknown output means **`unsure` (review)**. Never `pass`.
- Every verdict records the **graph run ID**, the nodes executed, and per-node cost and latency.
- Keep the old local pipeline behind a flag: `PAWLR_VERIFIER=graph|local`. `local` is the fallback and the benchmark baseline.

### Graph B: RESOLVE (second; the multiple-graph bonus)

Runs when a tick is in review or disputed, or when the buyer starts Recover. **Reuse the existing Recover and Reppo code. Do not rebuild it.**

| Node | Type | Work |
|---|---|---|
| Receipt check | SCRIPT | Validate the receipt; list the paid ticks that are disputed or failed |
| Seller evidence intake | SCRIPT | Accept seller counter-evidence (already supported by Pawlr), validate hashes, attach it to the case |
| Dispute class | DECISION (JEV) | `delivery_failure`, `factual_error`, `ambiguous_evidence` or `seller_added_evidence`, and the path to take |
| Case builder | AGENT (larger model) | Pair each disputed claim with its source quote and the seller's evidence; draft the refund claim text |
| Amount check | SCRIPT | Recompute the amount owed from the receipt. Code wins on any mismatch |
| Reppo case | SCRIPT | Send the structured case to Reppo through the existing client |

**Graphs combine:** Prove's `unsure` or `fail` hands off to Resolve with the tick's evidence and trace. Refunds stay requests and are never automatic.

**Proof-of-delivery receipt (build with Graph B):** per tick, a portable JSON record: agreed conditions hash, payment transaction hash, evidence hashes, graph run ID(s), verified findings, final decision. Produced by a SCRIPT node or buyer code. **Do not call it "signed" or "tamper-proof" unless a real signature is implemented and tested.**

### Graph C: PROMISE (third)

The buyer describes the service in plain language. AGENT interprets it into candidate requirements; SCRIPT extracts fixed constraints (limits, formats); DECISION (JEV) flags ambiguous or untestable requirements; SCRIPT builds and hashes the Delivery Conditions; **both parties approve before any payment**. An AI must never silently redefine what the seller promised.

### Graph D: CONTROL (fourth; mostly code)

Takes a Prove verdict plus the session state and returns a **recommended action**: `release`, `pause` or `block_seller`.
- SCRIPT: policy check (caps, remaining budget, tick count, consecutive failures)
- DECISION (JEV): classify risk level from the structured findings
- SCRIPT: assemble the recommendation

**Control can only tighten, never loosen.** It may pause or block. It must never authorize a payment that buyer code's caps or ledger forbid. Buyer code still enforces everything and is the only thing that signs payments.

### Roadmap only (do not build unless Maris says so, and never claim)

- **WATCH:** continuous SLA, availability and spend monitoring.
- **LEARN:** analysis of verification failures to improve future checks.
- **Verified service reputation history.**
- **Verification API, SDK and MCP tools.**
- **Verifying code, API results and data** (this round verifies document summaries only).

List these in the README "Roadmap" section as planned work, with one honest sentence each.

## 5. Hard rules specific to this round

1. **The Graph Sharding API is not publicly documented.** Do not invent endpoints, SDK calls, graph formats, node schemas, model IDs, parallel-branch syntax or run-ID fields. Get them **only** from the console, the docs page linked from the Expansion Round page ("Read the docs"), or material Maris pastes in. Record each one, with its source, in `docs/integration-notes.md` under "Graph Sharding".
2. If graphs can only be built in the console UI, write **exact step-by-step build instructions** for Maris (node by node, with each prompt, schema and model) in `docs/graph-build-guide.md`, and integrate by calling the published graph from code. If no way to call a graph from code exists, **stop and report** before going further.
3. Agree every node's input and output with a JSON schema, stored in `packages/verifier/graphs/`.
4. **Honesty:** remove every "Pawlr does not use Graph Sharding" statement and replace it with an accurate one. Do not claim faster, cheaper or more accurate results unless the benchmark shows it. If the gain is auditability rather than speed, say that.
5. Spend: SERV credits are limited. Print the estimated cost before any benchmark run, and stop for Maris above $2 per run.
6. No mainnet payments in this round unless Maris says "go mainnet". Use Kite testnet.
7. Apply the **Built vs Roadmap** rule (section 3) to every file you write.

## 6. Phases and gates

**Always keep a submittable state.** After Phase 7 the project can be submitted. Phases 8 to 10 only add to it, and each ends with the docs updated.

**Phase 0: Recon (stop for Maris after this).**
- Pull `main`, create `graph-sharding`, run every test and report the count.
- Map the actual verifier, buyer loop, Recover, Reppo client, benchmark and dashboard files with their paths. The expected locations are `packages/verifier`, `packages/buyer/src/run.ts` and `recover.ts`; confirm them.
- List what you need from Maris: the Graph Sharding docs or console screenshots, how a graph is called from code, whether parallel branches are supported, which models graph nodes can use, the exact deadline, and the SERV key in `.env`.
- **Gate:** report delivered, tests green, no feature code written.

**Phase 1: Graph discovery probe.** Build the smallest possible graph (one SCRIPT, one DECISION, one AGENT, and two parallel branches if supported) and run it once from code. Capture the real request, response, run ID and trace shape as fixtures.
**Gate:** one real graph run from code, recorded.

**Phase 2: Baseline the weakness.** Add benchmark scenarios **`plausible-wrong-number`** (numbers or direction flipped), **`plausible-wrong-claim`** (a fluent, unsupported statement) and **`plausible-wrong-entity`** (a wrong name or date). Add them **only through the seller's existing failure switch** and record them in the truth log. Run them against the current `local` verifier.
**Gate:** an honest baseline table of how many wrong outputs the current verifier accepts.

**Phase 3: Build Graph A (Prove).** Nodes, schemas, graph-call client, wired in behind `PAWLR_VERIFIER=graph`. Fixture tests from captured runs for: pass, numeric fail, claim fail, injection, graph error (must become review), JEV routing never skipping required nodes, branch disagreement (must become unsure), invalid quotes.
**Gate:** a real testnet session where good ticks pay, a plausible-wrong tick is caught by the graph, the buyer pauses, and no further tick is paid.

**Phase 4: Before-and-after benchmark.** Run all scenarios (original 7 plus the 3 new) through `local` and `graph`. Write `docs/benchmark-graph.md`:

| Metric | Local verifier | Graph verifier |
|---|---|---|
| Wrong outputs accepted | | |
| Correct outputs rejected | | |
| Unsure rate | | |
| Invalid quotes accepted (target 0) | | |
| Ticks paid after first bad tick (must be ≤ 1) | | |
| Cost per tick | | |
| Latency p50 / p95 | | |
| Share of nodes that run without an LLM | | |

**Gate:** the table comes from real runs, with the raw data saved.

**Phase 5: Build Graph B (Resolve)**, the handoff from Prove, seller counter-evidence and the proof-of-delivery receipt.
**Gate:** one disputed tick runs end to end through Resolve, including Reppo, and produces a receipt.

**Phase 6: Dashboard Graph Execution panel.** For each tick: graph used, run ID, each node (type, model, result, cost, latency), the verdict with its quote, the Kite testnet transaction link, the receipt, and the Resolve trace for disputed ticks.
**Gate:** the full flow is visible in the browser.

**Phase 7: Docs and submission pack (first submittable state).**
- README: a "Graph Sharding" section with a mermaid diagram of the Built graphs, why each node is code, JEV or an LLM, benchmark highlights, the live-versus-simulated table, and a **Built / Roadmap** table.
- `docs/graph-sharding.md`: full node tables and schemas.
- `docs/x-thread.md`: a draft thread. (1) Hook: "AI agents don't just need spending limits. They need to know the work they paid for was correct." (2) Console screenshot of the graph. (3) Each node type and why it got its model. (4) Before-and-after numbers. (5) A 30-second clip of a plausible-wrong tick caught and the meter pausing. (6) Which graphs are Built and which are Roadmap, then the repo link, tagging @openservai.
- `docs/screenshot-list.md`: exactly which console and dashboard screens Maris must capture.
**Gate:** Maris approves the docs.

**Phase 8: Graph C (Promise).** Gate: one real run with both parties approving the generated conditions. Update the docs, the Built table and the screenshot list.

**Phase 9: Graph D (Control).** Gate: one real run where Control pauses a session, and buyer code enforces it. Update the docs.

**Phase 10 (only if Maris says so): Roadmap items.** Never claim them unless built and run.

**Stop for Maris at:** the end of Phase 0, any undocumented Graph Sharding detail, a missing way to call graphs from code, a run costing more than $2, any mainnet action, and before merging to `main`.

## 7. Definition of done

- **Minimum:** Graph A verifies real ticks in the live product with run IDs on every verdict, and Graph B handles at least one real dispute with a handoff from Graph A.
- **Full:** Graphs C and D also have real runs.
- Payment authorization stays in buyer code, and graph errors never pay.
- The before-and-after benchmark comes from real runs, and no claim in any file goes beyond what the benchmark shows.
- Every graph named as Built has a run ID, a console screenshot and a recorded trace. Everything else is labelled Roadmap.
- All tests are green, and new tests cover every graph outcome.
- The README, docs, X-thread draft and screenshot list are ready for Maris to post and submit.
