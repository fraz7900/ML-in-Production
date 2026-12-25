# T-051 H15: a request and an upgrade in one packet keep no connection either (F-T-051-121)

H12a passed round 2. The reviewer found one more way to the same end, older than all of this and possible without a sign-in or a setting: a plain request and an upgrade request in ONE packet. The plugin fails before it calls `app.routing`, so the new code never sees the request; the connection stays, and `app.close()` hangs. It does not gate H12a, but it is closed before the server is ever reachable from outside.

**Read:** `data/reviews/t051-h12a-opus-r2.json` (121) in the main checkout, `ship/reports/review-artifacts/T-051/h12a-opus-r2/deep.probe.test.ts` (the reproduction), your own code in `app.ts` and `upgrade.test.ts`, the plugin's one file.
**Branch:** `agent/T-051-h15-pipelined-upgrade` from `7d86b119`. The first commit: the reproduction as a red test.

1. **The reviewer's proposal:** the time limit is set in an `upgrade` listener of our own on the server, which sees every upgrade before the plugin does, and is removed in `preClose`. If that covers all cases, it REPLACES the wrap around `app.routing`: one mechanism, not two, and the guard for the plugin changes with it. If it does not, tell me why before you build both.
2. A connection is let go when it did not become a WebSocket within a few seconds; one that did is never touched again. An answer still on its way to a slow reader is not cut (the reviewer's 24 MB in 18 s).
3. All tests of `upgrade.test.ts` stay and are green; new ones: the two in one packet, in both orders, several in one packet, and `app.close()` after each.
4. The comment in `app.ts` says exactly what the code does, no more.

About 80 lines. CRITICAL care, though no critical path: review follows. Tests: `upgrade.test.ts`, `client-version.test.ts`, events, closing, typecheck, lint, `check.sh`; the full backend suite once when no other full suite runs. Commands and the way to finish as in `h12-brief.md`. Text `data/pr-t051-h15-body.md`.
