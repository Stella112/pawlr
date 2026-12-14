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
