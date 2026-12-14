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
| 3–5 | | not run yet | | | not paid: the session paused after tick 2 |

Tick 2 was an **honest** output (seller failure staged only from tick 3). Prove v2's numeric script misread the range "3 to 5 business days", the same bug seen in benchmark run 2. Pawlr paused, so the cost of the mistake was a pause, not a payment.

**Handoff to Resolve** (automatic): run `f2fde463-30fe-489c-be61-2f92da1703e0`, 5.4 s, 2114 tokens, all 6 steps. Receipt and evidence checks ok, dispute class `factual_error`, amount owed if refunded 0.001 pUSD (code agreed, no corrections). The case builder paired the claim with the source sentence and found it **supported**: "no discrepancy is shown here". The Resolve case is the first place the false reject shows up.
Receipts checked with `eth_getTransactionReceipt` on `https://rpc-testnet.gokite.ai` (blocks 0x15078e1, 0x15078e2).
