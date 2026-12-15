# X thread (draft for Maris to post)

Every number and run ID here is from `docs/graph-live-runs.md` and `docs/benchmark-graph.md`. Attach the screenshots named in brackets (see `docs/screenshot-list.md`).

**1/**
AI agents don't just need spending limits. They need to know the work they paid for was correct.

Pawlr now runs its whole trust layer as six graphs on @openservai Graph Sharding, paying per tick over x402 on Kite testnet. 🧵

**2/** [Screenshot 1: Prove canvas]
Graph A, Prove, checks every paid tick in 9 steps:
- 4 code scripts (integrity, completion, number check, reconcile)
- 4 model steps, each pinned to the smallest model that does the job (Nano for screening and extraction, Mini for relevance and deep claim checks)
- 1 Jev decision that routes risky ticks to a deeper check

**3/**
Why mix them? Code is exact and free, so it does the hashing, counting and number matching. Models read meaning. Jev picks how deep to go, from structured fields only.

And one rule: only deterministic buyer code ever authorizes a payment. A graph error means "review", never "pay".

**4/** [Screenshot 6: benchmark table]
The test: summaries that sound right but are wrong ("30 days" becomes "60 days", a swapped entity, an invented policy).
- Prove graph: 0 of 45 accepted.
- Pawlr's old verifier: 1 of 45.

The honest part: the old verifier was already strong. The bigger win is that every verdict now has a run ID and a per-step trace.

**5/** [Clip: dashboard, wrong number caught, meter pauses]
Live on Kite testnet: the seller writes "60 days" where the policy says 30. Prove's number script catches it with no model involved, the meter pauses, and ticks 4–5 are never paid. The most the buyer lost was one tick (0.001).

**6/** [Screenshot 3: Resolve case panel]
Then the graphs corrected each other. Prove wrongly failed an honest "3 to 5 business days". Graph B, Resolve, built the dispute case and found the claim supported. Reppo's independent evaluators ruled 100/100, and the session resumed by itself. The real wrong number was still caught one tick later.

**7/** [Screenshot 4: Promise rules panel]
Graph C, Promise: the buyer describes the job in plain English. Every rule points to the buyer's own words. "Make it sound friendly" is flagged as untestable instead of guessed. Nothing is paid until buyer and seller both approve the same hash.

**8/** [Screenshot 5: Control line on a passed tick]
Graph D, Control, can only tighten. A tick passed, but the seller had failed 3 ticks in 30 minutes, so Control paused and the next 2 ticks were never paid. It can never release a tick the verifier failed.

**9/**
Graph E, Watch, reports service health from code-measured numbers. Graph F, Learn, reads the verdicts that got overturned and proposes fixes. It found the "3 to 5 days" range bug in Prove's own number step, with the evidence. Nothing is applied automatically.

**10/**
Built: Prove, Resolve, Promise, Control, Watch, Learn. All six have real runs and run IDs.
Known limits: the range bug is not fixed yet, steps run in sequence, and the receipt is not signed.

Repo: https://github.com/Stella112/pawlr
@openservai #GraphSharding
