# Graph build guide (for Maris, in the console)

Graphs are created only in the console: you paste a system prompt and OpenServ generates the steps (console.openserv.ai/graphs/docs §02). There is no documented API for creating them. Pawlr then calls the finished graph from code with its `gr_` id.

Parallel branches are not documented, so Prove is written as a sequence of steps. If the generated canvas shows parallel branches anyway, note it and screenshot it.

## Graph A: Prove

1. Open **console.openserv.ai → Graphs → New graph**.
2. **System prompt:** paste the whole of `packages/verifier/graphs/prove.prompt.md`.
3. **Agent model:** keep the default (`gpt-6-luna`) unless the list offers the `gpt-5.4` family; write down which models the list shows (I need the exact names).
4. **Name:** `pawlr-prove`.
5. Click **Generate** and wait a few minutes for the canvas.
6. In the graph's details panel, **Output schema → Custom**, paste `packages/verifier/graphs/prove.output.schema.json`. (If the panel only allows Inferred, leave it and tell me.)
7. Check the canvas against the prompt's 9 steps. Expected types:

   | Step | Expected type | Model to pin (if pinning is offered) |
   |---|---|---|
   | integrity_gate | Script | none |
   | completion_check | Script | none |
   | injection_screen | Agent | smallest available, effort low |
   | claim_extraction | Agent | small, effort low |
   | relevance_ruling | Agent | mid, effort low |
   | numeric_check | Script | none |
   | risk_route | Decision (Jev) | Jev (fixed) |
   | claim_verification | Agent | largest available, effort medium |
   | reconcile | Script | none |

   Generation may merge or rename steps. Screenshot the canvas either way, and tell me what differs; I will adjust the prompt.
8. Copy the graph's **`gr_` id** and send it to me (or put `PAWLR_PROVE_GRAPH_ID=gr_...` in `.env`).
9. Screenshots to keep for the X post: the canvas, and the details panel showing the step types and models.

Then I run `node --env-file=.env scripts/probe/graph.mjs <gr_id>` once. It sends the example tick from `prove.input.example.json` (a summary saying revenue *increased* 15% when the source says it *fell* 15%), records the response and its run ID, and you open that run in the console's **Runs** panel and screenshot it.
