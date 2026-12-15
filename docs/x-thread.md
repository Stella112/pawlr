# X thread (final, for Maris to post)

Facts are from [graph-live-runs.md](graph-live-runs.md) and [benchmark-graph.md](benchmark-graph.md). Each post fits X's 280-character limit.

**1/** [Video: `demo-video/pawlr-x-post.mp4`]
The policy says 30 days. The seller's AI wrote 60. Most agents would keep paying.

Pawlr caught it and stopped the money.

It's built on @openservai Graph Sharding: instead of one big prompt, the job is split into small steps, each with the right tool 🧵

**2/** [Image: `demo-video/openserv-promise-graph.png`]
What is graph sharding? One AI job, split into a graph of small steps:

• Code, when there's one right answer
• Small models, to read meaning
• Decisions, to pick the path

Pawlr has 6 graphs and 33 steps: 19 code, 9 agents, 5 decisions. This one is Promise.

**3/**
How the six connect:

• Promise: your words become testable rules
• Prove: checks every paid delivery
• Control: pay on, pause or block
• Resolve: builds the dispute
• Watch: service health
• Learn: finds weak checks

Only our own code can approve a payment.

**4/**
Replayed on 50 deliveries, no payments: Prove accepted 0 of 45 wrong ones and passed all 5 honest ones. Our old checker let 1 through.

Live, every step is a real x402 payment on Kite testnet.

Try it: https://pawlr.vercel.app
Code: https://github.com/Stella112/pawlr
