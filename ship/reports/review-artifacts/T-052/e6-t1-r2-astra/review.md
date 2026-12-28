# PASS · T-052 E6 part 2 · T1 · Astra round 2

Reviewed 8db07ae89f347a52a39a858c05a3db571eba9e9b through 09bc5e81b64b9492c1df252bdde52e85fc13d47e. The original base is 27f2f4440073a7f1bb05e019b8bc930d3cbaa705. All seven round-one groups are fixed. See result.json for individual IDs and the gate.

## Concurrent accepts

**Pre-existing.** In verified-base.log two requests from the same session waited on the pair key and then answered 503 and 200. In verified-head.log they answered 200 and 503. The separate forced test paused the media stub inside open. On both revisions the row existed in accepted state with room_ready_at still null. A second accept answered 503 internal. Releasing open let the first answer 200. A retry returned 200 with the same call ID. The stub opened one room.

The existing pending provisioning branch can return an accepted row before setup finishes. The action handler explicitly sends 503 then (base calls/routes.ts line 653, head line 666). That result cannot take the empty terminal fallback. No new finding.

## Answers to the delta brief

1. **961 fixed.** Eight call creation cases matched the original base and round one, with an exclusive pair key held. Stranger, unknown ID, removed friendship, block, closed peer and suspended peer returned 404 not_found. Own suspension with a valid session returned 403 suspended after the authentication layer's second look. An ended session returned 401 unauthorized. The repeatable-read snapshot uses decideRing for membership and status. checkedFriendship still runs after the media probe and under the keys, and decideRing runs again after the previous-call wait. The unchanged suspension tests passed.
2. **1001 fixed.** No supported path found to the new 404 while the row exists. Migration 001 requires one of six states. The live query covers ringing and accepted. The terminal query covers ended, expired, declined and cancelled. A viewer who misses the live row either gets an earlier missing-call refusal or falls through with a retained terminal row. Production transitions never make a terminal call live again. Migration 022 retains IDs and rejects reuse. Terminal actions on an existing terminal row return a result or throw their specific refusal. Retained cancellation, decline, end, expiry and expiry during the wait gave 409 on accept. Rolling back deletion while the final terminal read waited gave 409 conflict. Committed deletion gave 404 on head and 409 at round one. See probe-final.log, normal.log and prior.log.
3. **972 / 1002 fixed.** A transaction held the exclusive pair key until pg_stat_activity showed the expected shared or exclusive pair wait in this suite. It then ended the friendship and removed owner rows and notice, either keeping or deleting the friendship. All 24 checks gave 404, including v1/v2/v3 GET, ON, OFF, both confirmations and the v3 ordered delivery mint for each scenario. The mint returned the internal refusal before delivery. The eight v3 HTTP responses took 2001–2003 ms. After the wait, keyedActiveFriendship or offFriendship rechecks openness. The pair key stays held across subsequent owner, writer, call or session waits, excluding erasure until transaction end. A genuinely missing owner on an open pair returned 500. See probe-final.log.
4. **Notice and OFF.** Migration 021 backfills every friendship and installs an AFTER INSERT trigger. A transaction replayed the earlier migrations and verified one notice each for an old open pair, an old removed pair and a fresh pair. With notice deliberately missing, both a real OFF and a repeated OFF succeeded on all three versions. The toggle stayed off. A legacy mutual rise returned 500 and rolled back. Only a new mutual rise enters the legacy notice update.
5. **970 / 1000 and 971 fixed.** The VoIP callback identifies the call after the keyed delivery work. In 25 instrumented repetitions the sole blocking relationship was the actual viewer's lockCall backend waiting on the shared pair key. Under concurrent scoped tests the unchanged filtered case failed with 409 on base 30/30 and passed on head 30/30. The observer now filters by suite and advisory lock. Call creation passed 25/25 and deliberately waiting on a removed pair still failed. See base.log, repeat.log, trace.log, create25.log and slow404.log.
6. **973 and 974 fixed.** All 34 original cases and assertions remain. The media probe setup now explicitly accepts after delivery. The eight renamed S4 cases still verify refusal under the key. The new reconciliation test exercises the non-live missing-row path, the next call ending and an unrelated failure propagating. The internal live-only lookup of a missing call returns undefined. Commit 14c96b68 changes only the T1 test. The repair changes five production files and no test.

## New finding

**F-T-052-1110 · MINOR · new · open** at projects/yaarian/services/backend/src/t1-ended-pair.test.ts line 217. [ordinary mistake] Running the entire file with T1_ACCEPT_REPEATS=25 can exceed the test app's 120 registrations per minute. At repeat 22 registration 121 returned 429, which the fixture tried to parse as a registered account. Ten setup failures followed in that run. The default file and targeted repetitions pass. Document the name filter for stress runs or use separate test state. This does not affect the release gate.

## Reproduction and results

Run from the review worktree with scratch at data/t052-t1r2-a. Vitest used the installed dependencies, real local PostgreSQL and Redis, and at most two workers. No concurrent runs of the same test file. The in-memory transforms load all eight changed production modules when comparing older commits. Each fault ran in its own process with --no-fsModuleCache, a LOADED marker, an AssertionError and test counts.

- bash data/t052-t1r2-a/baseline.sh reproduces the scoped and repetition runs. The scoped command passed 1,127 tests in 53 files, three skipped. The scan found 72 lock sites and zero violations. There were Node MaxListenersExceededWarning messages in scoped.log. Normal T1 passed 41/41. The three additional notice schema tests passed in the combined run. The initial combined run with 30 repeats hit the registration limit (head.log).
- bash data/t052-t1r2-a/pending.sh passed 10 checks each on the original base and head. The first draft of this scratch stub intercepted the other test before its signal was initialized. Disregard pending-base.log. The corrected stub pauses only its own test.
- bash data/t052-t1r2-a/checks.sh passed 25 waiter traces, 15 round-one comparisons and 43 independent head checks. The four regression tests against round one failed as expected. The initial probe.log assumed two 200 responses. The corrected comparison also asserts retry success and the same call ID. The last command records the registration finding in limits.log.
- bash data/t052-t1r2-a/wait.sh passed 25 call-create runs and detected both planted faults.
- git diff --check 8db07ae8 HEAD and git diff --exit-code 14c96b68 HEAD -- '*.test.ts' passed.

| Fault log | Change | Assertion failure | Count |
| --- | --- | --- | --- |
| terminal.log | Restore the final 409 | 409 vs 404 on deletion | 1 |
| quiet.log | Treat missing mandatory consent as 404 | 404 vs 500 on open pair | 3 |
| wrong.log | Remap the first call refusal to conflict | 409 vs 404 on removed pair | 1 |
| notice.log | Require the notice update on OFF | 500 vs 200 | 1 |
| swallow.log | Suppress unrelated sweep errors | Resolved instead of rejecting | 1 |
| slow404.log | Wait on the removed pair before refusal | Observed a wait instead of immediate 404 | 1 |
| v3early.log | Treat an ended friendship as missing mandatory data on v3 confirm | 500 vs 404 | 2 |

The orchestrator reported 3,655 server tests passed, 10 skipped, typecheck and lint green. I did not rerun those broader checks or CI. The tests used HTTP injection, SQL deletion fixtures, the ordered mint directly and a media stub. They did not exercise a live erasing job, a real WebSocket client in the independent mint probe or real LiveKit. No tracked edits. Scratch retained for copying.
