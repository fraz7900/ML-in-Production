# Review: T-051 H12a fix pass (round 2), fresh Opus, a delta review of about 195 lines

Yaarian is a friends-first calling app. Round 1 found that a refused WebSocket request keeps its connection on the server for good (F-T-051-71, MAJOR). The builder found that it is older and wider: a bad URL, an over-long parameter and a request that arrives while the server closes do the same today, without any setting (F-T-051-111, pre-existing). The fix is one place in `app.ts` that covers all of them. You wrote none of it. **Your seat has little left this week: read narrowly, short runs, a short answer.**

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `ship/reports/review-artifacts/T-051/h10-fix-brief.md` part A; finding 71 in `data/reviews/t051-h12a-opus-r1.json`; reproduction `ship/reports/review-artifacts/T-051/h10-opus-r1/f71.probe.test.ts` (with `vitest.config.mjs` beside it); the rubric in `docs/review-protocol.md`; the source of `@fastify/websocket` in `node_modules` (one file).

**Diff:** `811a3015..7d86b119` (`services/backend/src/app.ts`, `upgrade.test.ts`). **Your folder** is in my message: `git switch --detach 7d86b119`, `npm run build:shared` in `projects/yaarian`. Status of F-T-051-71 and 111; new findings F-T-051-121 to 130.

**Look hardest at**
1. **Does any request with an upgrade still leave a connection?** Raw sockets: every answer before and after the plugin's hook, a client that never reads, never closes, sends half a request, sends two requests in one packet, a refused upgrade on a connection that was used before; HTTP/1.0; `Upgrade: h2c`; `Connection: upgrade` without an `Upgrade`. Count the sockets the server holds, also behind an open `app.close()`.
2. **Is a real WebSocket ever cut or changed?** Opening, staying open for a while, many beside refused ones, the app's own events after it, one that opens while the server closes; the sign-in through the subprotocol.
3. **The time limit for a client that takes nothing:** is it there, does it end only such ones, is a slow phone with a long answer cut?
4. **The guard for a plugin update:** does it turn red with a clear message when `app.routing` is no longer used?
5. The same trap elsewhere: the webhook server (reading is enough).
6. Two or three faults of your own.

**Checks:** `upgrade.test.ts`, `client-version.test.ts`, the tests of the events socket and of closing; typecheck, lint of the two files. No full run (clean: 2708).
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no backtick, no `xargs`, no variable in a redirect, no `rm`/`mv`; every script with `timeout 60`. One test run at a time. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t051-h12a-opus-r2/` at the ROOT of your folder, without links; leave it until I write that my copy is made. Schemas that you make are dropped by you, by full name. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal details in result files.
A BLOCKER or MAJOR needs a saved reproduction. Result file `data/t051-h12a-opus-r2.json` in the form of round 1. No read-back: start, and finish with the verdict, the status of the two points, new findings in one line each, what you did not verify.
