# Pawlr: full description

*Graph Sharding Expansion Round, OpenServ SERV Hackathon 02. Describes what is built and running on 15 December 2026.*

## In one line
Pawlr is the trust layer between AI agents and the services they pay: it proves each delivery is correct before the next payment goes out.

## The problem
AI agents now pay for services call by call. x402 moves the money, but nothing checks what came back. A dead service is easy to spot. The expensive failure is work that **looks right and is wrong**: the policy says 30 days, the seller writes 60, and the agent keeps paying.

## What Pawlr does
1. **Agrees the rules.** The buyer describes the job in plain words. Promise turns that into testable rules, and both sides approve the same fingerprint.
2. **Pays one tick.** One small x402 payment on Kite testnet.
3. **Proves the delivery.** Prove checks it against the agreed rules and the buyer's own copy of the source.
4. **Decides what's next.** A good tick leads to the next payment. A bad one stops payment. An unclear one goes to a person: in the demo, the buyer who started the session. Control can be stricter than the verdict, never looser.
5. **Handles the dispute.** Resolve builds the case. The owner can send it to Reppo's independent panel, and payments resume only if the panel passes the tick.

Payment comes before the check, so one bad tick can be paid. That tick is the most a buyer can lose.

## The six graphs
All six run on OpenServ Graph Sharding. Each has real runs with run IDs.

| Graph | Core job | Steps |
|---|---|---|
| **Promise** | Plain words into testable rules; flags what can't be tested | 5: 2 agent, 2 script, 1 decision |
| **Prove** | Is this delivery correct? Runs on every paid tick | 9: 4 agent, 4 script, 1 decision |
| **Control** | Release, pause or block the seller | 3: 2 script, 1 decision |
| **Resolve** | Builds the dispute case and the amount owed | 6: 1 agent, 4 script, 1 decision |
| **Watch** | Service health against limits, on demand | 4: 1 agent, 3 script |
| **Learn** | Finds weak checks and proposes fixes, on demand | 6: 1 agent, 4 script, 1 decision |

That is 33 steps: 19 scripts, 9 agents and 5 decisions, as counted by the OpenServ console. On 15 December the console showed 226 runs across the six graphs and two earlier versions of Prove, with $0.47 recorded cost.

**How they connect.** Promise sets the rules Prove checks against. Prove's verdict goes to Control. A fail or an unclear tick goes to Resolve with its evidence and run ID. Watch and Learn read the results of past ticks.

**Why different step types.**
- **Scripts** do anything with one right answer: hashes, lengths, number matching, sums.
- **Agents** read meaning, each on the smallest model that does the job: GPT-5.4 Nano for screening and listing, GPT-5.4 Mini for judging and writing.
- **Decisions** (Jev) choose between fixed options, such as a standard or deeper check, and can't skip a safety step.

Steps run in sequence, because parallel branches are not documented. Node tables: [graph-sharding.md](graph-sharding.md).

## What keeps it safe
- **Only Pawlr's own code can approve a payment.** Graphs check, advise and explain.
- Pawlr repeats the hash, freshness and length checks itself. A failed code check always wins.
- A pass needs a word-for-word quote. Without one, the tick goes to a person.
- A graph error, timeout or unreadable answer is never a pass.
- Code recalculates every amount owed and removes quotes that aren't in the source.
- The same tick is never paid twice.

## Payments: three separate layers
| Layer | Who | What |
|---|---|---|
| Approval | Kite Passport | The owner approves limits with a passkey |
| Enforcement | Pawlr | Checks every payment against those limits and its own caps before signing |
| Execution | x402 on Kite testnet | Pawlr's test wallet pays; the payment settles on-chain |

Passport does not make or block Pawlr's payments. With no active Passport session, only Pawlr's own caps apply. The token is Pawlr Test USD, a test token with no value.

## Evidence

### Live sessions: real testnet payments
- **The 60-day session** (`pawlr-a5d27c92-6ec`, under a Passport approval). Tick 1 was unclear and a person approved it. Tick 2 passed. At tick 3, Prove's number-check script found "60 days" against 30. Payment stopped, Resolve built the case, and ticks 4–5 were never paid.
- **A mistake corrected** (`pawlr-d83afa8e-101`). Prove v2 wrongly failed an honest tick. Resolve found the claim supported, Reppo scored it 100, and the session resumed.
- **Control alone** (`pawlr-ffa281c6-cfa`). The tick passed, but the seller had failed 3 ticks in 30 minutes, so Control paused. The next two ticks were never paid. Those failures were staged; staged failures now count only inside their own session, while real ones count everywhere.
- **Promise** (`pawlr-16f6970b-81d`). "Make it sound friendly" was flagged as untestable. Starting was refused until the buyer approved, and the seller approved the same fingerprint.
- **Learn.** It found v2's misreading of "3 to 5 business days". A person rewrote the step, and v3 now reads it correctly.

Run IDs and transactions: [graph-live-runs.md](graph-live-runs.md).

### Replay benchmark: no payments
The same 50 prepared deliveries, judged by the original verifier and by Prove v3 with live model calls.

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

## Live, replayed, not built
- **Live:** the six graphs, x402 payments on Kite testnet, Passport approval with Pawlr's enforcement, human review, Reppo disputes, a delivery receipt per tick, the dashboard, and the SDK in the repository.
- **Benchmark replay:** the comparison of the two verifiers.
- **Roadmap, not built:** checking code, API results and other data; a shared seller reputation service; a hosted verification API and MCP tools; mainnet payments.

## Known limits
- It verifies document summaries today. Other kinds of work need their own checks.
- Prove can be stricter than a person, and sometimes asks for a review it didn't need. Those mistakes pause a session.
- On live data, Learn once named the wrong step. Pawlr recounts the finding in code and shows its own.
- The API returns only a graph's final answer, so each step's input, output, time and cost are shown in the OpenServ console's Runs panel, not in Pawlr's dashboard.
- Delivery receipts are not signed. Refunds are requests, not automatic.

## Tests
173 automated tests pass. They cover the payment caps, the no-double-payment ledger, Passport limits, and every graph's failure paths.
