# T-051 H15b: how long a stranger can hold a connection, and how soon the server stops (F-T-051-131 to 135)

H15 passed (`data/reviews/t051-h15-opus-r1.json` in the main checkout: each point has its repair, tried by the reviewer; probes `h15-*.probe.test.ts` in `ship/reports/review-artifacts/T-052/e2b-opus-r1/`). These points are closed before the server can ever be reached from outside.

**Branch:** `agent/T-051-h15b-limits` from `aecfa7a5`. Red test first for each point.

1. **135, a request that never ends:** a limit for a whole request (`requestTimeout`, 30 s, a named constant with its reason). Look whether an ordinary slow phone could meet it with the largest body we take; what the client gets; that the WebSocket and answers under way are not touched.
2. **135, the close:** a request that is answered after the close has begun does not leave a kept-alive connection behind that holds the close: the close ends within a few seconds after the last answer is out.
3. **131:** as the first step of the close all upgrade listeners go, before the plugin's own step: a late upgrade gets its 503 at once, also in one packet with a plain request. The pause of the present test moves behind the plugin's hook.
4. **132:** a request with an unknown `Expect` is answered 417 by us and counts as an answer owed, so that an upgrade behind it is let go at once. `Expect: 100-continue` works as before.
5. **133:** the entry of the map goes when its answer has finished or closed, if it is still the latest one.
6. **134:** the two missing rows of the table, with a limit of about 2 s.

The comment in `app.ts` names the jobs as they are then. About 130 lines; past 200 stop with the cut.
Checks: `upgrade.test.ts`, `client-version.test.ts`, events, closing, start and stop, typecheck, lint, `check.sh`; the full backend suite once when no other full suite runs. Commands and the way to finish as in `h12-brief.md`; faults with proof that each has loaded. Text `data/pr-t051-h15b-body.md`.
