# X thread (final draft for Maris to post)

Screenshot numbers are from [screenshot-list.md](screenshot-list.md). Facts are from [graph-live-runs.md](graph-live-runs.md) and [benchmark-graph.md](benchmark-graph.md).

**1/** [Clip: the 60-day tick turns red]
The policy says 30 days. The seller's AI wrote 60.

It reads perfectly. Most agents would keep paying.

Pawlr caught it and stopped. It now runs as six connected graphs on @openservai Graph Sharding, with x402 payments on Kite testnet.

**2/** [Screenshot 1: landing page flow]
How the six connect:
• Promise: your words become testable rules
• Prove: checks every paid step
• Control: pay on, pause or block
• Resolve: builds the dispute
• Watch: service health
• Learn: finds weak checks

**3/** [Screenshot 3: Prove canvas]
Prove has 9 steps, each the right type for its job:
• Code for hashes, lengths and numbers
• Small models for reading meaning: GPT-5.4 Nano to screen, Mini to judge
• A Jev decision to pick a standard or deeper check

Only our own code can approve a payment.

**4/** [Screenshot 4: run 29852821, numeric_check open]
The "60 days" was caught by a plain code step, with no model making the call.

Payments stopped. Resolve put the claim next to the exact policy sentence and worked out the refund. The last two payments never happened.

**5/** [Screenshot 6: Control run]
Control can be stricter than the verdict, never looser.

In another session a delivery passed, but that seller had failed 3 times in 30 minutes. Control paused anyway.

**6/** [Screenshot 5: Resolve run]
It gets things wrong too. An earlier Prove failed an honest "3 to 5 business days".

Resolve found the claim was supported. Reppo's independent panel scored it 100. Payments resumed. Learn spotted the bug, and we fixed the check.

**7/** [Screenshot 2: benchmark table]
We replayed 50 prepared deliveries through both versions, with no payments:

• Wrong ones accepted: 0 of 45 (our old checker: 1)
• Honest ones passed: 5 of 5 (old checker: 5)

It's slower, and the old one was already good. But every verdict now has a run ID and a full trace.

**8/**
What it doesn't do yet: it only verifies document summaries, it runs on testnet, and you pay for one bad step before it stops.

Try it: pawlr.vercel.app
Code: github.com/Stella112/pawlr
