# Pawlr demo script (about 3 minutes)

**The story:** the policy says 30 days, the seller writes 60, and Pawlr stops paying.

**Before recording**
- In the dashboard, check that Kite Passport says "approved with a passkey" (the current session expires on 22 December).
- Run one practice session so the seller's summaries are cached.
- Practice runs with a staged failure don't affect later sessions.
- An honest tick sometimes comes back "unclear". Click "It's fine, continue" in the same browser tab; no password needed. Have the admin password ready only if you want to show a Reppo dispute.
- In the OpenServ console, open the Prove graph's Runs panel in another tab.

---

**0:00 – 0:20 · The problem** (landing page)
> "AI agents pay for services call by call, and nothing checks what came back. The dangerous failure isn't a broken service. It's an answer that looks right and is wrong. Pawlr proves each delivery before the next payment."

**0:20 – 0:45 · Six graphs** (scroll to the payment flow, click Prove)
> "Six graphs on OpenServ Graph Sharding. Promise agrees the rules. Prove checks every paid tick. Control decides whether to keep paying. Resolve builds the dispute. Watch and Learn look after the service and the checks. Code does the exact work, small models read meaning, and a decision step picks how deep to go."

**0:45 – 1:10 · Agree the rules** (dashboard)
- Type in **Describe what you want**: "At most three sentences per section. Keep every number of days and dollars. Make it sound friendly."
- Turn on **Test Pawlr: make the seller misbehave**, pick the plausible wrong number, from tick 3.
- Click **Review the agreement**. Point at the flagged "friendly" request, then approve.
> "Promise turned my words into rules, and told me what it can't test instead of guessing. Nothing is paid until the seller and I approve the same fingerprint."

**1:10 – 1:30 · The limits** (Kite Passport box)
> "Three separate jobs. I approved these limits in Kite Passport with a passkey. Pawlr checks every payment against them. The payment itself is x402, on Kite testnet."

**1:30 – 2:05 · The catch** (Agree and start paying)
- Ticks 1 and 2: open one transaction. If a tick is unclear, approve it on camera: "It wasn't sure, so it asked a person."
- Tick 3 turns red.
> "Sixty days. The policy says thirty. It reads perfectly, and a plain code step caught it. Payment stops, and ticks 4 and 5 are never paid."
- Switch to the OpenServ console, open the same run ID, and click **numeric_check**.

**2:05 – 2:30 · Control and Resolve** (tick 3, then the case panel)
> "Control agreed with the stop. It can also stop on its own: in another session it paused after a good tick, because the seller had failed three times in half an hour. Resolve has already built the dispute: the claim, the exact policy sentence, and the amount owed."
- Optional: send it to Reppo with the admin password.

**2:30 – 2:50 · Evidence** (landing page, "What we measured")
> "In a replay of 50 deliveries, with no payments, Prove accepted none of the forty-five wrong ones. And when an earlier version got an honest tick wrong, Resolve and Reppo put it right, and Learn found the bug."

**2:50 – 3:00 · Close**
> "Payments prove money moved. Pawlr proves the work was right."

---

### Do not say
- That Pawlr checks a tick before paying for it. It pays, then checks; one bad tick is the most you can lose.
- That Control stopped the 60-day session. Prove's verdict did; Control agreed.
- That Passport makes or blocks the payments.
- That the benchmark made payments.
- That the token is real money, the SDK is on npm, or that Pawlr checks anything other than document summaries today.
