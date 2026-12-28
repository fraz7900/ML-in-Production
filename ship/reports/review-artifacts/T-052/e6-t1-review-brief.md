# Review of T-052 E6 part 2, slice T1: pairs that are no longer open (round 1, full)

You are a fresh reviewer; you did not write this. CRITICAL slice (`consent/**`, `calls/**`, chat): one Opus and one Astra review at the same head. Head, base and your folder are in my message.

**What it is.** The erasing job will take the exclusive key of a pair and delete its rows. Today a request for a pair that has ended waits behind that key, and some routes crash with a 500 when the row is gone after the wait. T1 changes both: every route that needs an OPEN friendship looks first, without a key, and gives 404 if the pair is not open; after a wait a missing row is 404. Nothing is erased here.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` Part D, `docs/review-protocol.md`; `ship/reports/review-artifacts/T-052/e6-design.md`, section 5, "No waiting, no crash"; `e6-s1-t1-brief.md` beside it (T1 and "Both"); in `ship/decisions.md` D-345 and the entry of 18:24 EST, 2026-12-27.

**Decided already, judge T1 by it:** the replies of `POST /v1/calls/:callId/actions` stay exactly as they are, also "accept" for a pair that has ended (409). A 404 only for ended pairs would tell the called person that it was no ordinary cancel (D-345). Only a row that is gone after a wait becomes 404. There is no route for unfriending in the server; tests set that state by SQL.

**Look hardest at**
1. **Is every place found?** Go yourself through every route and job that takes the pair key or reads a friendship, its consent rows, its notices or a call after a wait. Which still waits for an ended pair, which still has a `!` or a `throw new Error` that becomes a 500, which changed although the brief excludes it (reporting, blocking, reports within the 48 hours, history of calls)?
2. **The decision is still made under the key.** The first look may only refuse. Can anything be granted, sent or written on the strength of the look before the key: a block, a suspension or an end that comes in between?
3. **Can somebody learn something?** Compare status, body, headers and time for a stranger, an unknown id, a blocked, an unfriended and a closed pair, and for a pair whose other person is suspended or deleted; for the person's own suspension the 401. The v3 routes keep their fixed 2 seconds also on the new paths. Does the time now tell "ended" from "never existed"?
4. **`lockCall` and its callers:** it now gives `undefined` for some callers and 404 for others. Go through every caller, also the jobs and webhooks: is a call that has ended still handled as before (room cleanup, tokens, delivery of the ring), and does no job stop halfway through its list, or stay silent about a real fault, because of the new catch in `reconcileAcceptedCalls`?
5. **`loadOrderedConsent`:** a missing owner row was an error of the server and is now 404. Can that hide a real fault for a pair that is OPEN?
6. **Locks:** the order of locks is the same, no new exception in the scans, no new deadlock. Try the legacy PUT, v3 and a block against each other on one pair.
7. **The tests:** real locks, red on the base for the right reason, no test made weaker. The second commit also changes the new test file: is each case of the red commit still there?
8. **The own commit for F-T-051-790** (tests only): green in the forced case, still red with a planted second read.

**Faults:** plant at least four of your own beside those of the builder, one at a time, each with a proof that it was loaded (`--no-fsModuleCache`; a red must show an AssertionError and a count of tests).

**Checks:** the new test, `src/consent*`, `src/consent/**`, `src/calls/**`, chat, `src/safety/**`, `src/lock-sites*.test.ts`, typecheck, lint. No full backend run: I do that. At most 2 workers. Do not run the same file twice at once on one database.

**Findings, rules of work, read-back and form of the report:** as in `e6-s1-review-brief.md` beside this file, from "**Findings:**" to the end, with the questions 1 to 8 of this page. First the read-back in five lines, then stop and wait for my go.
