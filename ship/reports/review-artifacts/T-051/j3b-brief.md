# T-051 J3b: "ready" is never late, and a stop holds no connection back (after Astra's group A3)

Server only. **Branch:** `agent/T-051-j3b-ready-and-stop` from the head of J3a. Results in the main checkout: `data/reviews/t051-h1h2-astra-r1.json` (FAIL), `t051-h12a-`, `t051-h15-`, `t051-h15b-`, `t051-h1e-astra-r1.json`; reproductions `ship/reports/review-artifacts/T-051/astra-a3/readiness.mts` and `events-close.mts`. First commit: both reproductions as red tests in our own suite.

1. **F-T-051-331 (MAJOR):** `ready.ts`: an answer counts only within one second from the start of ITS check, measured with the elapsed clock and also when the timer itself is late. An unanswered old check never makes the server ready again; only a fresh one does. There is still at most one question at a time to the database.
2. **F-T-051-326 (MAJOR, older):** once the closing of the subscriptions has begun, `listen` takes no new connection and refuses; one that is just being made is given back. A sign-in to `/v1/events` that is on its way then ends like any request during a stop. Look with the same eyes for every other place that takes a connection after its `close`: list them.
3. **311:** the comment about the 10 seconds is made true (they can end a permitted sign-in while the database is slow), and a test holds a slow sign-in apart from a silent open socket. If raising the limit is harmless, propose it.
4. **321:** the overlap tests also say which requests reached the routing. **327:** the 30 seconds stand as a number in a test.
5. **336:** `check:image` compares names and contents of the migrations in the image with those of the commit.
6. `scripts/prune-runtime.mjs` is used by nothing any more: `git rm` it on this branch, with what names it (D-526; it stays in git's history). Check first that nothing calls it; if something does, leave it and tell me.

7. From Astra's group A8 (`data/reviews/t051-j1-astra-r1.json`, `t051-j2a-`, `t051-j2b-astra-r1.json`; scripts `T-051/astra-a8/`): **F-T-051-391:** friend calls switched on with the placeholder LiveKit host (`.invalid`) is refused at the start in staging and production, with a word of its own. **371:** the connection of the readiness check is counted in the sum of the pools. **384:** the pass that prepares rooms opens none for a practice call while practice is switched off; clean-up goes on (CRITICAL `calls/**`: smallest change, own test).

At most 300 lines with tests; past 400 stop with the cut. No new image now. Own test database `yaarian_j3_test`; the full backend suite once at the end. Rules for commands and the way to finish as in `j1-brief.md`. Text `data/pr-t051-j3b-body.md`. Open cases: stop once with options and your recommendation.
