**unfriend-server FAIL** at 39a2ade2e. **unfriend-tests FAIL** at 49bd974f5. See result.json for complete findings.

The worktree was at 49bd974f5. I reviewed the server changes against bcc3633a8 and the test additions against 39a2ade2e. I ran the shared build once before testing. The assigned b lock protected the build, backend typecheck, lint, named tests and database cleanup. The local sandbox initially refused Postgres (EPERM). The approved runs used only yaarian_unfriend_rev_a_test, dropped at the end.

- F-T-027-321 BLOCKER. A JSON object with an extra key removed the friendship and both consents and ended the call.
- F-T-027-322 MAJOR. A v3 socket received consent.updated while U5 passed.
- F-T-027-323 MAJOR. U4 passed with no cleanup when another request was waiting.
- F-T-027-324 MAJOR. The action-first test no longer verifies that DELETE wrote the marker before erasure.
- F-T-027-325 MINOR. S7 allowed an additional change to since.
- F-T-027-326 MINOR. Swapping the accounts in only one old-call GET survived U5.
- F-T-027-327 MINOR. A lost commit acknowledgement can yield 500 after storage.

## Seven checks

1. Checked strict input, atomicity, idempotence, retained messages, re-friending and ordinary call events. Both roles, ringing and accepted friend calls, an accepted practice call, rollback after the call and cleanup writes, and room outage passed. The body probe failed. Expiry takes precedence in endLiveCall by inspection.
2. A shared in sorted order then P exclusive protects a second read, friendship update, consent delete and sorted live call locks. Keyed call, chat, v3, legacy consent and membership work meets P before the contested rows. Status changes take A exclusive. The last erasure step and consent erase use P exclusive. The chat final update takes no subsequent pair or call key. The call erase step takes P before calls. The ring sweep and room repair take call then cleanup and do not acquire P while holding them. The cleanup inbox retry is after release. The era reset takes friendships before consents. I found no cycle. Actual waits included every U4 case, a shared P holder, held call, block behind that wait and both erasure orders. I did not force every reverse ordering or simultaneous live closure, sweep and room repair.
3. The original comparison had an empty list, twelve 404s, old call GET and end 200, token 403 and report 204. Added v2/v3 OFF, repeat DELETE, accept/decline/cancel, Call-View 2 and v1/v2/v3 sockets against both acts. All passed. Both push entry points are spied on. No provider ran. Foreign IDs are filtered before the keys. S7 tests include the erased ID. In six local samples per state the first DELETE after a block took 2.39–5.95 ms, versus 11.38–19.12 after closure and 11.06–20.15 after suspension. Active first removals were similar to closure. Repeats overlapped at 1.47–4.70 ms. This is a one-use difference between a write and a fast path, with no repeatable state discriminator established. No device or wide-area timing test.
4. Simulated database failure before commit, lost acknowledgement, failure on the cleanup lock after commit, and actual stub close failures. See observations.jsonl and F-T-027-327. No database service or network was stopped.
5. Verified both end expressions after ordinary removal and preservation of the earlier end on a closed account. Tested a simultaneous extra change to since and a no-op on a bare row. See F-T-027-324 and 325.
6. 29 new tests passed, then 1,288 tests passed in the regression run. Removed pair lock failed U4, retained consent failed U1/U3/U8, generic event failed U5, stranger write and 404 for unknown or repeated DELETE failed U3, skipped held row failed both held-row cases, and a rethrown cleanup failure failed U8. The extra surviving faults are recorded separately. Suspended and client-version lists expanded. Receipt tests retained the checks after retirement. Calls-off still asks every writing route, though its block now follows removal of the same pair. Backend typecheck and root Yaarian lint passed. No full suite, CI or real LiveKit.
7. Confirmed the old-app exception, route registration, fixed warning code and the 5 s held-call rollback. README needs the commit qualification above.

## Reproduction files

The saved review copies are under data/unfriend-review/projects/yaarian/services/backend/src/safety. Only scratch copies contain faults. The following commands ran from the corresponding backend directory. The first two used the original worktree, the last two used the scratch copy. The first failed attempt inside the network sandbox ran no tests. The scratch rerun included the shared tsconfig.base.json after the first scratch runs warned that it was missing.

```
flock -w 7000 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 DEPLOY_ENV=test YAARIAN_TEST_DATABASE=yaarian_unfriend_rev_a_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 src/safety/unfriend.test.ts src/safety/unfriend-privacy.test.ts src/safety/unfriend-races.test.ts
flock -w 7000 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 DEPLOY_ENV=test YAARIAN_TEST_DATABASE=yaarian_unfriend_rev_a_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 src/auth/suspended.test.ts src/calls-off.test.ts src/client-version.test.ts src/consent-receipts.test.ts src/safety/erase/last-step.test.ts src/safety/erase/s7-worlds.test.ts src/safety/erase/s7-model.test.ts src/safety/erase/s7-cases.test.ts src/lock-sites.test.ts src/lock-sites.pstatic-s5d2.test.ts src/pair-lock.test.ts src/pair-lock-deadlock.test.ts src/pair-lock-orderings.test.ts
flock -w 7000 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 DEPLOY_ENV=test YAARIAN_TEST_DATABASE=yaarian_unfriend_rev_a_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 src/safety/fault-key.test.ts src/safety/fault-consents.test.ts src/safety/fault-event.test.ts src/safety/fault-stranger.test.ts src/safety/fault-unknown.test.ts src/safety/fault-held.test.ts src/safety/fault-room.test.ts src/safety/fault-repeat.test.ts src/safety/probe-privacy.test.ts src/safety/F-T-027-321.test.ts src/safety/probe-commit.test.ts src/safety/erase/probe-s7.test.ts src/safety/erase/probe-bare.test.ts src/safety/probe-v3.test.ts src/safety/probe-cleanup.test.ts
flock -w 7000 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 DEPLOY_ENV=test YAARIAN_TEST_DATABASE=yaarian_unfriend_rev_a_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 src/safety/probe-waiter.test.ts src/safety/probe-control.test.ts src/safety/probe-extra.test.ts
```

For replay, use the original source at the reviewed head. The named files below are also in ship/reports/review-artifacts/T-027 in this review worktree. For 322–326 passing means the original assertions did not catch the planted error. Keep those fault copies in a test workspace only.

| Artifact suffix | Place under src/safety | Expected observation |
|---|---|---|
| 321 | F-T-027-321.test.ts | Fails until the body is refused |
| 322 | probe-v3.test.ts | Receives the injected v3 echo and still passes U5 |
| 323 and 323-control | probe-waiter.test.ts and probe-control.test.ts | The mock confirms six losses, all race and main tests pass |
| 324 | erase/probe-bare.test.ts with bare-copy.ts in src/safety | Real lock then no write on a bare row still passes both orders |
| 325 | erase/probe-s7.test.ts | Probe passes and the extra change is in the journal |
| 326 | probe-privacy.test.ts | U5 passes the switched IDs |
| 327 | probe-commit.test.ts | Simulated database failures and timing, as in observations.jsonl |

The instrumented copies for 326 and 327 append observations four levels above the backend inside the scratch layout. The scripts prepare.py, privacy.py, more.py and races.py document fault creation. No edits to tracked files.
