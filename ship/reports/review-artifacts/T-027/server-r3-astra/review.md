# T-027 D-646 reviewer A

The two unmodified files are run from the worktree's projects/yaarian/services/backend.

```
flock -w 7000 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 DEPLOY_ENV=test YAARIAN_TEST_DATABASE=yaarian_unfriend_r3_a_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 src/safety/erase/s7-model.test.ts src/safety/unfriend-privacy.test.ts
```

The scratch directory is data/unfriend-review3. Its prepare.py and then checks.py create test variants from the reviewed head when run from the worktree root in a fresh checkout with dependencies. The files already exist here. Commands and test results for the generated copies appear in mutation-evidence.txt and control-evidence.txt. Run each from the scratch projects/yaarian/services/backend with the assigned database available. The first copy lacked tsconfig.base.json, which produced Vite warnings. checks.py copies it for the second run.

## F-T-027-411 and F-T-027-466

The model cases at lines 88–97 precede the random run. C and D have already blocked. Closing A, E, H and K leaves their friendships unmarked. The prior probes and report may not change these rows. The new counter advances on each of the four rows. trace-normal.txt records the unmarked rows immediately before sending each operation. BA and GH show blocks, FE and LK show friendships (DELETE). The checks of attempted routes in both phases, invalid requests, empty journal and permitted writes are still present. At step 29 both block faults fail when B tries A. At step 31 the DELETE fault fails when F tries E.

Constant counter variants fail with the missing order at step 140. In model-block-actual and model-removal-actual only the order changes while the counter keeps alternating, and both pass. A second run records actual unmarked attempts in observe-always-delete. Change the conditional reversal at line 401 to an unconditional reversal, leaving line 402 alone. trace-always-delete.txt shows four DELETE attempts on unmarked rows and zero blocks there, yet all three model tests pass. This is a weakness in detecting a future edit of the test itself. The reviewed code always runs both operations serially in the intended order. Record the first executed callback on each unmarked row to make the coverage assertion independent of the counter.

## F-T-027-412

A single answer per variant changed identically on both sides before normalization. Each failed at the group comparison. The four friendship cases were GET messages, GET v1 consent, POST v2 confirm and POST calls. Each of GET call, accept, decline, cancel, end and token failed independently. Two further variants used shared schemas for false 200 responses to v1 consent GET and v2 confirmation. All 22 requests are still awaited in their original order.

The call was already ended by X. Y was its callee. Shared friends.ts lines 141–162 and calls.ts lines 48–103 preserve ordinary call behavior and specify the ended payload without an accept marker. calls/routes.ts lines 66–86, 136–149 and 593–611 allow a participant to read the call and route the actions to calls/terminal.ts lines 29–37. Y's accept and decline conflict with the ended state. Only X could cancel, so Y gets not_found. Repeating end returns the ended view. rooms/mint-precheck.ts line 31 and rooms/eligibility.ts lines 140–143 refuse this token with 403 not_accepted. Timestamps and pair IDs are normalized as before.
