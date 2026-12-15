# Pawlr on OpenServ Graph Sharding

Pawlr pays a service one tick at a time over x402 on Kite testnet, checks every delivery, and stops paying the moment delivery fails. In this round, the checking and the decisions around payment run as **six graphs on OpenServ Graph Sharding**. Each graph mixes SCRIPT steps (code, no model), DECISION steps (Jev) and AGENT steps (a model chosen and pinned per step).

All six are **Built**: each has real runs from code with run IDs, captured traces (`packages/verifier/test/fixtures/graph/`) and live runs on the deployed console (`docs/graph-live-runs.md`). Nothing below is planned work.

**One rule across all six:** a graph can advise, draft, check and explain, but **only deterministic buyer code authorizes a payment**. Buyer code re-checks every graph answer and wins on any disagreement. A graph error, timeout or unreadable answer never releases money.

## How Pawlr calls a graph

From the console docs (`console.openserv.ai/graphs/docs`):
- `POST https://inference-api.openserv.ai/v1/responses` with the SERV key.
- `model` is the graph's `gr_` id, and the run input is JSON in `instructions`. Pawlr also sends `max_output_tokens`.
- The run ID comes back in the `x-openserv-request-id` header.

Code: `packages/verifier/src/graph.ts` (transport and Prove), `resolve.ts`, and `shards.ts` (Promise, Control, Watch, Learn). Each graph was generated in the console from `packages/verifier/graphs/<name>.prompt.md` with strict input and output schemas.

**Parallel branches** are not documented, so every graph runs its steps **in sequence**.

## The six graphs

| Graph | id | When it runs | Built evidence |
|---|---|---|---|
| **A. Prove** | `gr_0e70254f7b3478ba` (v3; v2 `gr_01dc5f9b3b213cb7`, v1 `gr_8d53bc1ac9973818`) | every paid tick | 3 replay benchmarks (50 ticks each), and every live session below |
| **B. Resolve** | `gr_904cf6eb71e5eb8f` | when Prove fails or holds a paid tick | live handoff, then a Reppo ruling that resumed the session |
| **C. Promise** | `gr_9105281f034a3dd2` | before a session, from the buyer's own words | live session, approved by both parties |
| **D. Control** | `gr_4c238d9e5a04828b` | after every verdict | live run where Control paused a passed tick |
| **E. Watch** | `gr_148284516829a433` | on demand from the dashboard | live run on the console's last hour |
| **F. Learn** | `gr_546f9692cfd472c2` | on demand from the dashboard | live run over the ledgers, plus the probe that found the range bug |

### A. Prove: is this delivery correct?

| # | Step | Type | Model | Work |
|---|---|---|---|---|
| 1 | integrity_gate | SCRIPT | none | Session, tick, freshness, conditions hash, source and output hashes |
| 2 | completion_check | SCRIPT | none | Sentence count, key terms |
| 3 | injection_screen | AGENT | GPT-5.4 Nano | Instructions hidden in the seller's output |
| 4 | claim_extraction | AGENT | GPT-5.4 Nano | Every factual claim as structured JSON |
| 5 | relevance_ruling | AGENT | GPT-5.4 Mini | On topic, with a verbatim quote |
| 6 | numeric_check | SCRIPT | none | Every number and direction word against the closest sentence in the buyer's own text. v3 reads a range such as "3 to 5 days" as two numbers |
| 7 | risk_route | DECISION | Jev | standard or deep, from structured fields only |
| 8 | claim_verification | AGENT | GPT-5.4 Mini | Deep route only: supported, contradicted or not found, with a source quote |
| 9 | reconcile | SCRIPT | none | Code failures win; contradicted or not found fails; no majority vote |

**What buyer code adds** (`graphVerifyTick`):
- It runs its own integrity and completion checks; a code failure is always a fail.
- A missing required step means unsure.
- A pass needs a verbatim quote and every step agreeing.
- Any graph error means unsure, never pass.

**Replay benchmark of v3**, 50 ticks per verifier, no payments (`docs/benchmark-graph.md`): Prove accepted **0 of 45** wrong ticks (44 failed, 1 held after a timeout) and passed all 5 honest ones. The original verifier accepted 1 of 45 and passed all 5 honest ones. v2 had wrongly failed 1 honest tick and held 1.

### B. Resolve: build the dispute case

| # | Step | Type | Model | Work |
|---|---|---|---|---|
| 1 | receipt_check | SCRIPT | none | The receipt matches; lists the disputed ticks |
| 2 | evidence_intake | SCRIPT | none | Source and output hashes; the seller's counter-evidence |
| 3 | dispute_class | DECISION | Jev | delivery_failure, factual_error, ambiguous_evidence or seller_added_evidence, and the path |
| 4 | case_builder | AGENT | GPT-5.4 Mini | Pairs each disputed claim with its source quote and the seller's note; drafts the refund request |
| 5 | amount_check | SCRIPT | none | Price × disputed ticks |
| 6 | reviewer_case | SCRIPT | none | The text sent to Reppo |

**What buyer code adds** (`resolveCase`):
- It recomputes the disputed ticks and the amount owed; code wins.
- It drops any quote that is not word for word in the section.
- Graph scripts have no network access, so buyer code sends the case through the existing Reppo client.
- A Resolve error falls back to the original Reppo input, so a dispute is never blocked.
- Refunds are requests only.

**Delivery receipt.** Every paid tick also gets a proof-of-delivery receipt (`GET /console/api/sessions/:id/receipts/:tick`). It holds the conditions hash, payment, evidence hashes, Prove and Resolve run IDs, findings, the reviewer's verdict and the decision. It is marked **`signed: false`**.

### C. Promise: turn the buyer's words into testable conditions

| # | Step | Type | Model | Work |
|---|---|---|---|---|
| 1 | interpret | AGENT | GPT-5.4 Mini | Requirements, each with the exact phrase of the buyer it comes from |
| 2 | extract_constraints | SCRIPT | none | Sentence limits, key terms, freshness and tick count from the text, clamped |
| 3 | assess_requirements | AGENT | GPT-5.4 Nano | Added by the console's generator: classifies each requirement |
| 4 | testability | DECISION | Jev | testable, ambiguous or untestable; ready or needs clarification |
| 5 | build_conditions | SCRIPT | none | The rule text, flagged items and notes |

**What buyer code adds** (`draftPromise`):
- It drops any requirement whose phrase is not in the buyer's words.
- It clamps every number again.
- The agreed base rule always comes first.
- Code builds and hashes the Delivery Conditions.
- **The buyer approves the hash, then the seller approves the same hash at start. Nothing is paid before both.**
- The seller honours the agreed length by keeping the first `maxSentences` sentences of its honest summary.

### D. Control: release, pause or block the seller

| # | Step | Type | Model | Work |
|---|---|---|---|---|
| 1 | policy_check | SCRIPT | none | Remaining budget, tick count, streak of non-passes, seller failure rate |
| 2 | risk_level | DECISION | Jev | low, medium or high, from structured findings and the seller's recent record |
| 3 | recommend | SCRIPT | none | release, pause or block_seller, with the reason |

**What buyer code adds** (`adviseControl` and `runTicks`):
- It applies the advice **only when it is stricter** than the verdict.
- A release on a failed tick is ignored.
- block_seller needs a failed tick and code's own count at the threshold; the console then refuses new sessions for 10 minutes.
- The seller's record comes from Pawlr's own ledgers. A session with a staged failure counts only towards itself, and never blocks the seller for other visitors.
- A person can override a Control pause for one session; Control cannot override a person.

### E. Watch: is the service healthy?

| # | Step | Type | Model | Work |
|---|---|---|---|---|
| 1 | metrics | SCRIPT | none | p50 and p95 tick latency, failure rate, graph error rate, spend against caps |
| 2 | status | SCRIPT | none | ok, degraded or down, plus the breaches. The prompt asked for a decision; the generator built it as code |
| 3 | alert_text | AGENT | GPT-5.4 Nano | One plain sentence per breach |
| 4 | assemble_response | SCRIPT | none | Added by the generator |

Code measures the snapshot (seller health call, sessions, ticks, spend, graph runs) and computes its own status from the same numbers, which wins if they differ.

### F. Learn: which check is wrong?

| # | Step | Type | Model | Work |
|---|---|---|---|---|
| 1 | aggregate | SCRIPT | none | Per Prove step: flagged, overturned, overturn rate |
| 2 | pattern_class | DECISION | Jev | check_bug, seller_pattern or none, plus the focus step |
| 3 | propose_fix | AGENT | GPT-5.4 Mini | Concrete rule changes, each citing real record IDs |

The console counts 6 steps in this graph: 1 agent, 1 decision and 4 scripts. A run reports only the three named above; the generator added the other scripts.

**What buyer code adds:**
- It drops any proposal that cites records that don't exist, or an example that isn't in them.
- It recomputes the finding itself, and its finding wins.
- **Proposals are never applied automatically.**

## What the live runs showed (full table in `docs/graph-live-runs.md`)

- **Prove caught a wrong number with code alone.** Session `pawlr-bff23b08-001`, tick 3: "60 days" for 30, caught by numeric_check. Ticks 4–5 were never paid.
- **The graphs corrected each other.** In session `pawlr-d83afa8e-101`:
  - Prove v2 wrongly failed an honest tick ("3 to 5 business days").
  - Resolve built the case, run `f2fde463…`, and found the claim supported.
  - Reppo ruled **ship, 100** and the session resumed by itself.
  - The real wrong number was caught at tick 3.
- **Promise kept the buyer in charge.** Session `pawlr-16f6970b-81d`: conditions came from plain English, "make it sound friendly" was flagged rather than guessed, and starting was refused until the buyer approved. The seller approved the same hash.
- **Control was stricter than the verifier when it should be.** Session `pawlr-ffa281c6-cfa`, tick 1: Prove passed it, but Control paused because the seller had 3 failed ticks in 30 minutes. Ticks 2–3 were never paid.
- **Learn found a real bug, and it was fixed.** Probe run `52762f00…` proposed a fix for v2's numeric_check range bug, citing the overturned tick. A person rewrote the step, and v3 passed the same text (run `ec8d69fa…`) while still failing "60 days" (run `d1a6949a…`).
- **The whole chain in one session.** `pawlr-a5d27c92-6ec`, under a Kite Passport approval: an unclear tick approved by a person, a pass released by Control, "60 days" caught by numeric_check, Resolve's case built, ticks 4–5 never paid.

## Honest limits

- Prove sometimes returns unsure on honest work, because its relevance step did not copy a quote word for word. Tick 1 of the 60-day session is an example; a person approved it.
- On deep routes Prove can be stricter than a person would be. For example, "within 14 days" was failed when the source says "within 14 days of approval".
- On the live ledgers Learn's own finding pointed at the wrong step. Code's count was shown instead.
- Steps run in sequence; parallel branches are not documented.
- The API returns only the final answer and token counts. Each step's input, output, time and cost are in the OpenServ console's Runs panel; Pawlr does not reproduce or estimate them. The step models shown in the dashboard are the ones pinned in the console, not values returned by the run.
- The receipt is not signed. Refunds are requests.
- Everything runs on Kite testnet with pUSD. No mainnet payment was made.
