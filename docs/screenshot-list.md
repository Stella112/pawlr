# Screenshots to capture (Maris)

The OpenServ console is at console.openserv.ai → Graphs. The dashboard is the Pawlr console page. Save each one as `docs/screenshots/<number>-<name>.png`.

| # | Where | What to capture | Proves |
|---|---|---|---|
| 1 | Console → Graphs → `pawlr-prove` (v2, `gr_01dc5f9b3b213cb7`) | The full canvas with all 9 boxes | Graph A structure |
| 2 | Same graph → click the claim_verification AGENT box | The panel showing the pinned model (GPT-5.4 Mini, Low) | Per-step model pins |
| 3 | Console → `pawlr-resolve` (`gr_904cf6eb71e5eb8f`) | The canvas | Graph B |
| 4 | Console → `pawlr-promise` (`gr_9105281f034a3dd2`) | The canvas (5 boxes) | Graph C |
| 5 | Console → `pawlr-control` (`gr_4c238d9e5a04828b`) | The canvas (3 boxes, no AGENT) | Graph D |
| 6 | Console → `pawlr-watch` (`gr_148284516829a433`) | The canvas | Graph E |
| 7 | Console → `pawlr-learn` (`gr_546f9692cfd472c2`) | The canvas | Graph F |
| 8 | Console → Prove → Runs | Run `b28dda6f-7ab7-4557-9027-1bb6c4c49912` open, numeric_check highlighted | A wrong number caught by a script |
| 9 | Console → Prove → Runs | Run `2e82ae53-112f-4846-8886-763258721482` (the honest "3 to 5 days" tick failed) | The limit, shown honestly |
| 10 | Console → Resolve → Runs | Run `f2fde463-30fe-489c-be61-2f92da1703e0`, case_builder output | Handoff from Prove |
| 11 | Console → Promise → Runs | Run `52737fe6-56fa-402e-99ed-972d5e5c6693` | Conditions from the buyer's words |
| 12 | Console → Control → Runs | Run `310df3f6-dfd8-4f24-bca6-ef8f29984641` (pause on a passed tick) | Control tightens |
| 13 | Console → Watch → Runs | Run `26ce87da-9855-401a-9fa0-2ad462ea10a3` | Graph E live |
| 14 | Console → Learn → Runs | Run `52762f00-ef1d-41a5-ab29-3740150aa3b6` (range bug proposal) | Graph F live |
| 15 | Reppo public feed | Eval `cmxnyft1q000008l2paqob7et` (ship, 100) | Independent ruling |
| 16 | Dashboard | Run a session with a description in "Describe what you want", then capture step 2 with the Promise panel and the approve button | Promise in the product |
| 17 | Dashboard | A session with "plausible wrong number" from tick 3: the tick list with the Graph execution panel and the Resolve case | Prove and Resolve in the product |
| 18 | Dashboard | "Check service health" and "Find weak checks" results | Watch and Learn in the product |
| 19 | testnet.kitescan.ai | Tx `0xa6aa04bd7cc15d98f65c81da7dc9997cd3ac2c6d39f742ec1fd269ab10bbb3f4` (the bad tick, paid then caught) | Real x402 payment |
| 20 | `docs/benchmark-graph.md` on GitHub | The run 2 table | Before-and-after numbers |

**Clip (30 s):** in the dashboard, run 5 ticks with "plausible wrong number" from tick 3. Record from Start until the "never paid" line appears.
