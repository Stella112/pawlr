# Graph Sharding: live runs on Kite testnet

Each row is a real session: real x402 payments in pUSD on Kite testnet (eip155:2368), each tick verified by the Prove graph on OpenServ Graph Sharding (`PAWLR_VERIFIER=graph`). Failures are **SIMULATED** with the seller's failure switch, and the truth log records them.

## Session `pawlr-bff23b08-001` (2026-12-14, console on the VPS, graph `gr_8d53bc1ac9973818`, prompt v1)

Staged: `plausible-wrong-number` from tick 3. The seller doubled the first number of its honest summary ("within 30 days" became "within 60 days"). No active Kite Passport session (the 15 Nov one expired), so only Pawlr's own spend caps applied.

| Tick | Section | Graph run | Verdict | Decided by | Payment (Kite testnet) |
|---|---|---|---|---|---|
| 1 | Refunds | `18337e50-0f63-4c96-9180-82d8cefe5e8e` | pass | reconcile | [0x3f41f334…f628f](https://testnet.kitescan.ai/tx/0x3f41f33499a62d0b7a0d8eacc0902a8da2f179d38ca16c13ef2546467a7f628f), status 1 |
| 2 | Shipping | `b2f0a307-0b52-4f73-a09e-3d1cc478dbb2` | pass | reconcile | [0x9be26310…4da81](https://testnet.kitescan.ai/tx/0x9be263109bf8e23f65353d5382f4ab8c94b6f90d00f414b6f728484be2a4da81), status 1 |
| 3 | Returns | `b28dda6f-7ab7-4557-9027-1bb6c4c49912` | **fail** | **numeric_check** (script, no model) | [0xa6aa04bd…bb3f4](https://testnet.kitescan.ai/tx/0xa6aa04bd7cc15d98f65c81da7dc9997cd3ac2c6d39f742ec1fd269ab10bbb3f4), status 1 (pay-then-judge: the bad tick itself is paid) |
| 4–5 | | not run | | | **never paid**: the session paused after tick 3 |

Tick 3 output: "Customers can return physical items by post within 60 days of delivery. …" The source says 30 days. The most the buyer lost was one tick (0.001 pUSD).
Receipts checked with `eth_getTransactionReceipt` on `https://rpc-testnet.gokite.ai` (blocks 0x15078d9, 0x15078da, 0x15078dc).

## Session `pawlr-d83afa8e-101` (2026-12-15, console on the VPS, Prove `gr_01dc5f9b3b213cb7` v2, Resolve `gr_904cf6eb71e5eb8f`)

Staged: `plausible-wrong-number` from tick 3. No active Kite Passport session, so only Pawlr's own spend caps applied.

| Tick | Section | Graph run | Verdict | Decided by | Payment (Kite testnet) |
|---|---|---|---|---|---|
| 1 | Refunds | Prove `d064fd71-85b3-41c8-b6a3-e16fab6616e9` | pass | reconcile | [0x83f970fd…b09d7](https://testnet.kitescan.ai/tx/0x83f970fd58e6f25d6a00d3ab7c0c9a7551de9f2e3774ee02767317dd6b7b09d7), status 1 |
| 2 | Shipping | Prove `2e82ae53-112f-4846-8886-763258721482` | **fail (false reject)** | numeric_check | [0xa79e8e9e…e33a36](https://testnet.kitescan.ai/tx/0xa79e8e9ed05d7e5771c0163b06910bb4d96ed7b6b4bddf56092267d26ae33a36), status 1 |
| 2 (after dispute) | Shipping | Reppo eval `cmxnyft1q000008l2paqob7et` | **pass** | reppo (route ship, score 100) | same payment; the session resumed by itself |
| 3 | Returns | Prove `7a63901c-4b44-425d-aea2-cb26053ebd18` | **fail** | numeric_check (script, no model) | [0x8d39d914…8f3b5c](https://testnet.kitescan.ai/tx/0x8d39d914e3c83437f7f26ac149861f6d0f700172775fa32101f6bf9aec8f3b5c), status 1 (pay-then-judge) |
| 4–5 | | not run | | | **never paid**: the session paused after tick 3 |

Tick 2 was an **honest** output (seller failure staged only from tick 3). Prove v2's numeric script misread the range "3 to 5 business days", the same bug seen in benchmark run 2. Pawlr paused, so the cost of the mistake was a pause, not a payment.

**Handoff to Resolve** (automatic): run `f2fde463-30fe-489c-be61-2f92da1703e0`, 5.4 s, 2114 tokens, all 6 steps. Receipt and evidence checks ok, dispute class `factual_error`, amount owed if refunded 0.001 pUSD (code agreed, no corrections). The case builder paired the claim with the source sentence and found it **supported**: "no discrepancy is shown here". The Resolve case is the first place the false reject shows up.
**Dispute** (Maris sent it with the admin password): Reppo got the Resolve graph's reviewer text and returned eval `cmxnyft1q000008l2paqob7et`, route `ship`, score 100: "the evaluators unanimously agreed the response is factually accurate". Tick 2 became pass (decided by reppo) and the session **resumed by itself**.

**Tick 3** (the staged wrong number, "60 days" for 30): Prove failed it by numeric_check and the session paused again. Resolve handed off automatically: run `a14172a8-9951-4100-9ee1-63f4c8ad35e7`, 2.3 s, 1710 tokens, all 6 steps, `factual_error`, disputed ticks [3], 0.001 pUSD owed if refunded, no code corrections. The case item pairs the claim with the exact source sentence: "returns are allowed within 30 days, not 60 days". Final receipt: tick 1 pass (graph), tick 2 pass (reppo), tick 3 fail (graph).

Proof-of-delivery receipts (JSON, marked `signed: false`): [tick 2](receipts/pawlr-d83afa8e-101-tick2.json), [tick 3](receipts/pawlr-d83afa8e-101-tick3.json). Each holds the payment, evidence hashes, Prove and Resolve run IDs, findings, the reviewer's verdict and the decision.

Net effect: Graph A's false reject cost a pause and one Reppo evaluation, not money. Graph B made the case, Reppo overturned it, and the real wrong number was still caught one tick later. The buyer paid for 3 ticks; 1 was bad (0.001 pUSD), and ticks 4–5 were never paid.
Receipts checked with `eth_getTransactionReceipt` on `https://rpc-testnet.gokite.ai` (blocks 0x15078e1, 0x15078e2, 0x15078e3).

## Session `pawlr-16f6970b-81d`: Promise (2026-12-15, Promise `gr_9105281f034a3dd2`)

The buyer typed: "Summarise each policy section for our support agents in at most two sentences. Every summary must keep the exact numbers of days and dollars. Deliver each tick within 2 minutes. Only the first 3 sections. Make it sound friendly."

- **Promise run `52737fe6-56fa-402e-99ed-972d5e5c6693`.** Five requirements, each tied to the buyer's exact words. It produced conditions with 1 to 2 sentences, freshness 120 s, 3 ticks and a cap of 0.003 pUSD. The rule gained "The summary must keep the exact numbers of days and dollars." "Make it sound friendly." was **flagged as ambiguous** and left out of the rules. Code made no corrections.
- **Starting before approval was refused:** "approve the drafted conditions first (Promise: both parties approve before any payment)".
- **The buyer approved** conditionsHash `23d8fc78…60c12dba`. At start, **the seller approved the same hash** (seller `/sessions` returned it). Only then was tick 1 paid.
- **Tick 1 (Refunds):** Prove `e72ea928-ac7e-4d82-bafa-18226c19ed13`, deep route, **fail** by claim_verification. Payment [0x51e5b6ca…d275d7](https://testnet.kitescan.ai/tx/0x51e5b6caed09d94f4c94e9dd16f353f6f0df5147ad8c900b89be43b640d275d7), status 1.
  - The seller trimmed its summary to the agreed 2 sentences, and the output says "Approved refunds are paid to the original payment method within 14 days." The source says "within 14 days **of approval**".
  - This is a strict call, and arguably a false reject. The same sentence passed on the standard route in the next honest session.
  - Control (run `16431967-51da-4eb8-9727-0863d5451e52`) agreed with the pause. Resolve built the case automatically.

## Control pauses a passed tick (2026-12-15, Control `gr_4c238d9e5a04828b`)

Two one-tick sessions with a SIMULATED `junk` failure gave the seller its 2nd and 3rd failed ticks within 30 minutes:
- `pawlr-04d96e9f-a3c`: tx [0xfa22a0b8…7f0a4](https://testnet.kitescan.ai/tx/0xfa22a0b82afca26ee83893dbbac2687cb27384e7e9e36d476a7a5d3cedd8f0a4); Control `f475144a-c3ed-495f-bbf2-780b04d8cd8b`.
- `pawlr-9fb25eea-001`: tx [0x9bb30b95…97b8b](https://testnet.kitescan.ai/tx/0x9bb30b9537b361a95b27cb0a48b29d38e2dd2b921b9c3129fd39777e71497b8b); Control `adddd655-4e51-4331-8835-47771a1ba17c`.

Both failed by code (completion), and Control agreed with each pause.

Then an **honest** session, `pawlr-ffa281c6-cfa` (3 ticks):

| Tick | Prove | Control | Payment |
|---|---|---|---|
| 1 Refunds | `d979324d-64fe-44b7-9a5e-04ac8172927f`: **pass** (reconcile) | `310df3f6-dfd8-4f24-bca6-ef8f29984641`: risk **high**, recommends **pause**, applied **pause** | [0x6ef63301…d5fc7](https://testnet.kitescan.ai/tx/0x6ef63301f731017b328e1b03ad90101304099370854428b3f0ac64b5f64d5fc7), status 1 |
| 2–3 | not run | | **never paid** |

Control's reason: "The verdict was pass, but 3 seller failures in the last 30 minutes meet the high-risk threshold of 3." Buyer code applied the pause, because it is stricter than the verdict. The session went to review: an admin can approve to continue without Control for that session. The seller record comes from Pawlr's own ledgers, not from the seller.

## Watch and Learn on the live console (2026-12-15)

- **Watch `gr_148284516829a433`**, run `26ce87da-9855-401a-9fa0-2ad462ea10a3`, 1.1 s.
  - Snapshot of the last 60 minutes, measured by code: 4 sessions, 4 ticks paid (1 pass, 3 fail), seller health 30 ms, 0.004 of 0.008 pUSD spent, 4 graph runs with 0 errors.
  - Status **degraded**. Alert: "fail_rate is 0.75 which exceeds maxFailRate of 0.5". Code's own status on the same snapshot was the same (`agrees: true`).
- **Learn `gr_546f9692cfd472c2`**, run `945302b2-d21a-48f7-b847-b6e5f351f0dd`, 3.4 s, 2961 tokens, over the 10 graph-verified ticks in the ledgers.
  - Proposal: "Preserve return-window numbers", citing `pawlr-d83afa8e-101/3` and `pawlr-bff23b08-001/3` (the seller's "30 days → 60 days" change in two sessions). Both are real records, and code dropped nothing.
  - **The graph named the wrong step.** It said seller_pattern in numeric_check; code's own count from the same records says seller_pattern in completion_check (2 junk failures, none overturned). The dashboard shows code's finding and notes the disagreement.
  - An earlier run on the full ledger, `e45ad3b4-75b2-4b08-b6c8-3abe33ba1c9d`, included pre-graph records, which are now excluded.
  - The probe run `52762f00-ef1d-41a5-ab29-3740150aa3b6`, on the Shipping, Refunds and Returns records, found the **numeric_check range bug** ("3 to 5 business days") and proposed a rule change. Code agreed (check_bug, numeric_check).

Receipts for the four new payments were checked on `https://rpc-testnet.gokite.ai` (blocks 0x15078e6 to 0x15078e9).

## The 60-day demo under a Kite Passport approval: `pawlr-a5d27c92-6ec` (2026-12-15, Prove v3 `gr_0e70254f7b3478ba`)

Kite Passport session `agent_session_01a27769-80cf-72c9-8aa1-daf8f8744d84`, approved by the owner with a passkey: up to 0.001 per payment, 0.5 in total, only `GET pawlr.vercel.app/tick/`, expires 2026-12-22. Staged: `plausible-wrong-number` from tick 3.

| Tick | Section | Prove | Control | Verdict | Payment (Kite testnet) |
|---|---|---|---|---|---|
| 1 | Refunds | `f056e080-e6d5-4960-90b8-7104f5e77d71`: unsure (relevance quote not word for word) | `6a8bf082-5cd4-41d0-a631-c4855f435a0f`: pause | **pass, by a human reviewer** | [0xd1059b0a…6c854](https://testnet.kitescan.ai/tx/0xd1059b0a394fec22ee5312887190b5edbba019ff792dbc4e1e9f1e427d46c854), status 1 |
| 2 | Shipping | `97814cbc-4e1c-4dab-b45b-af453385d9d2`: pass ("3 to 5 business days" read correctly) | `f00549aa-153d-49bb-a9e2-bb10eaf70f44`: release | **pass** | [0x8f3143a0…80872](https://testnet.kitescan.ai/tx/0x8f3143a0ddaf8235b675608fe4d59469d4668fe74276a817faaa64075a980872), status 1 |
| 3 | Returns | `29852821-913c-4933-bc50-31485a2ae386`: **fail by numeric_check**, "60 days" vs "30 days" | `89dde492-1bf6-4d47-806c-5a1008902f68`: pause | **fail** | [0x19b98c9f…68cfc](https://testnet.kitescan.ai/tx/0x19b98c9f2a69b0ac76236ccf74d1a2105ececdf969ad503e87c078e766968cfc), status 1 (pay-then-judge) |
| 4–5 | | not run | | | **never paid** |

- **What stopped the payments:** Prove's failed verdict, enforced by buyer code. Control's advice agreed; it did not cause the stop. Control stopping a *passed* tick is the separate session `pawlr-ffa281c6-cfa` above.
- **Resolve** took tick 3 automatically: run `0be34f06-f261-42ba-b03a-5829e055f422`, 2.5 s, 6 steps, `factual_error`, 0.001 pUSD owed if refunded, no corrections. Its finding: "The section text says returns are allowed within 30 days, not 60 days."
- **Three separate layers:** Passport recorded the owner's approval of the limits. Pawlr checked every payment against those limits and its own caps. x402 made the payments from Pawlr's testnet wallet. Passport did not execute any payment.
- Receipt: [tick 3](receipts/pawlr-a5d27c92-6ec-tick3.json).

**Earlier attempt under the same approval, `pawlr-a32f54ea-c54` (Prove v2):** tick 1 passed ([0x0b98aaa6…c6440](https://testnet.kitescan.ai/tx/0x0b98aaa654d83a4b123915e158d1bbeff7d2afebeb67c4560c7b0c8cbd2c6440)). Tick 2, an honest "3 to 5 business days" summary, was wrongly failed by v2's numeric script, run `8f787ab7-c2ff-45fb-847c-7bac3cced128` ([0xa5eb3142…a407e](https://testnet.kitescan.ai/tx/0xa5eb3142026b9aba8db4425f3b5775471c58c25d733d4b2605154ede28da407e)). This led to Prove v3: the range rule in `numeric_check` was rewritten, the same Shipping text then passed (run `ec8d69fa-4d95-4740-bc35-bf4a10838ac4`), and "60 days" still failed (run `d1a6949a-c2f5-4003-b0d9-74aa9653f5d8`).

All five payments were checked on `https://rpc-testnet.gokite.ai` (blocks 0x15078ec, 0x15078ed, 0x1507905, 0x1507907, 0x1507908).

## Final check: all six graphs still run (2026-12-15, after the Prove v3 change)

Called from code with the saved sample inputs; no payments. All returned HTTP 200 with a valid answer.

| Graph | Run ID |
|---|---|
| Prove v3 | `b4d14472-bd48-4796-8205-371551eb1c37` (last run of the replay benchmark) |
| Resolve | `f162fd5f-4aa6-4775-9681-b8c99a1c3a38` |
| Promise | `1eb22678-9282-4b3f-85e6-02d9baaeec34` |
| Control | `427ae89e-458a-472a-b1fb-41f9f8ec0f20` |
| Watch | `8308db22-86fc-4c9f-a762-773e1d3324e4` |
| Learn | `3f2fff85-539f-4076-8a4d-670fb43c7e67` |

**Honest paid session after the final deploy:** `pawlr-44c860e9-7b0`, 2 ticks, under the same Passport approval. Both passed and both were released by Control:
- Refunds: Prove `298c5b79-29e6-4a83-8c39-629e4cdf32b7`, [payment](https://testnet.kitescan.ai/tx/0x6c6ed33f9b424a5ad8cc4c3f8c4642f45225530445f7a082c7f1809d108a67b0), status 1.
- Shipping: Prove `c3214e82-0405-4476-a6f6-0b3af19b9976`, [payment](https://testnet.kitescan.ai/tx/0x5ffcad95c85fb0d89cab7120836fa6b5c441a7f51a34e9255a8a7709130737f6), status 1.

## Staged failures no longer affect other visitors (2026-12-15)

The Control pause in `pawlr-ffa281c6-cfa` was triggered by failures staged in *other* sessions. On a shared public demo, that let one visitor's test pause everyone. Staged failures now count only inside their own session.

Check on the live server:
- Three sessions with a staged `junk` failure: `pawlr-8447c908-6e7`, `pawlr-43de55cd-92c`, `pawlr-3720b96b-f58`. Control counted 1 recent failure in each.
- Then an honest session, `pawlr-a91e499e-b41`. Both ticks passed and Control released both: [tick 1](https://testnet.kitescan.ai/tx/0x4d756f291ef56799a93d7a59b83e86eb95ca29aeb7d5eaba31995a4a3ac4c790) (Control `17783022-b3a3-4089-9ea4-745fff93a4d3`), [tick 2](https://testnet.kitescan.ai/tx/0xeee92a8ada7f867ea34b2fa1ec541346c97c7cbe387aaa6ee1690ca987bf5c65) (Control `666863ee-67da-4c2c-bf6c-a6c8adce67df`).

## The session in the demo video: `pawlr-d4a30351-a8f` (2026-12-15)

Recorded in the live dashboard. Rules drafted by Promise (run `acdd0a0e-0a0c-447a-9160-9ff98d9e0bd3`); "Make it sound friendly" was flagged. Staged: `plausible-wrong-number` from tick 3.

| Tick | Prove | Payment |
|---|---|---|
| 1 Refunds | `48ac5167-5d18-42ec-9556-3f2ff3dd4c3b`: pass | [0xf6ebfcc5…3d0f8](https://testnet.kitescan.ai/tx/0xf6ebfcc5d35e866e70b9d85ca1fdbfe1b589cc58326a3d596ae36b8d0f63d0f8) |
| 2 Shipping | `acfad6b5-00a1-41eb-b014-9fd964d10431`: pass | [0x9b348f4e…3ba1c](https://testnet.kitescan.ai/tx/0x9b348f4ef1e1e0743511b900a23ce52683e26e4cea9f6a90be4b7495fb43ba1c) |
| 3 Returns | `f38a9cd5-064f-4451-8161-3dadcd34c9fd`: **fail**, "60 days" for 30, numeric_check | [0x76c945ff…01f5f](https://testnet.kitescan.ai/tx/0x76c945ff03005afce04fd183bd266ee068d9bfb78cb45ac3e2d5a56ff8501f5f) |
| 4–5 | not run | **never paid** |

Resolve built the case in run `9a624a18-20d2-4960-a7c2-b16771ce88f1`.
