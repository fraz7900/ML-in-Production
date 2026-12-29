# T-056: sign-in lets go of a phone that has left (D-610). Branch `agent/T-056-signin-gone`, head 75a45038d, base 0fbbc538a

**Change (3 files, 12+ 8- lines):** `lookupOnPool` releases the connection unharmed and throws `budgetExpired()` before
`BEGIN` when the signal is aborted; `lookupSession` takes the signal as a 4th parameter; `admitAuthenticated` hands
`scope.signal` to the lookup, and `authenticate` passes it on. No new limit, no new log line. Callers without a signal
are unchanged. No spy on `lookupSession` needed a change.
**Tests:** `auth/session-gone.test.ts` (153 lines): A, B, E red without the repair; C, D green both ways.
Typecheck 0, lint 0, 352 of 352 in the named files. The full run is the orchestrator's.

**For the reviewers**
- **E is reachable only by a reset.** A phone that ends its connection in the orderly way (FIN) while its upgrade waits
  is not noticed: Node leaves the upgraded socket half open and `@fastify/websocket` `onUpgrade` listens for `'error'`
  only, so no `close` fires (checked in plain Node 24.21: destroy and end heard nothing, reset closed the response).
  Its lookup still runs, as before. Not repaired: outside this slice.
- A phone that left before its connection arrived now ends as 503 `internal`, also where its token was unknown (before:
  401). Nobody receives the reply; the status in the existing request log line changes.
- A lookup is skipped, not taken out of the pool's queue: each gone phone still receives a connection and returns it.
- A gone phone is only known once the server has read its end; one that leaves after `BEGIN` runs to its end (C).
- Phones that stay are not in this slice.

**Work rules**
- dcg refused two commands with a `>` redirect: **747403** (overwrite of my scratch `red.log`) and **044916** (new file,
  in the same command as its `mkdir`). Neither ran. After the first I ran the tests without a redirect; after the
  second I did not redirect again and wrote these excerpts with the Write tool.
- The first red run had two faults of my test (one listener per phone fired on the first request; the `connect` wrapper
  dropped the pool's callback). Fixed in 953828ac1; the red run was repeated with the fixed test.
- For that and the earlier red runs I changed one condition by hand and restored it; the tree is clean at 75a45038d.
- Scratch `data/t056-signin/` is left, with `probe.mjs` (the Node check) and the first red run's `red.log`.
