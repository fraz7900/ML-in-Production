# T-052 F7f independent delta review

From the root at 7a00f449 with the existing Node 24 dependencies, local Postgres and Redis, and yaarian_f7fs_test reserved exclusively for this run, run `bash data/f7f-s/run.sh`. Use a clean tree. The test harness creates the database. The exit trap drops that exact database without terminating other sessions. Use a fresh scratch copy for a rerun because runs.log appends.

The script runs typecheck, lint and both F7 files, then lost.raw, truncated, caller, miss and skew serially with one worker and no filesystem module cache. For each fault inspect the .loaded marker and .log failure site alongside runs.log. The runner checks the original against HEAD and restores it in finally with byte comparison. No test file is mutated by those five jobs.

## Results

Clean 30/30, typecheck and lint passed. The first truncated run targeted a misspelled filename and failed the load check. Disregard the first four lines of runs.log. After restoring, I corrected the path and ran all five again with faults.sh, requiring a failed test count, AssertionError and the intended case. Each loaded and was restored byte for byte. The database was verified absent.

| Fault | Observed failure |
|---|---|
| lost.raw | DELETE waiting, zero reports. Slow 204 failed the 404 check at clock line 308. |
| truncated | Cases 2 and 9 received one message instead of two. |
| caller | Ten case 1 variants returned 204 instead of 404 at story line 240. Both block variants passed. |
| miss | First report returned 204 before INSERT, skipping overlap. Zero rows failed clock line 330. |
| skew | Adding one microsecond to the evidence time failed clock line 330. |

## Retry audit

- Case 4 before uses the pause after deletion. A failed block check stops finalization for this candidate and the final block count and erased state remain mandatory. After checks erasure before blocking and checks both again. Neither retries.
- During, missing the first wait means no block started. Missing the second still awaits the block's 204 and row check in finally. Either miss requires erasure after another round. A counted overlap still needs the lock chain, failure word and recorded 250 ms timeout.
- Case 5 report first always checks 204, one row with the message ID, text and exact time, and staff display before retry. If INSERT waited, erasure is checked while held and after release.
- Erase first sends nothing if the first wait was missed. Otherwise 404, zero reports and three unmarked messages are mandatory regardless of the second wait. The holder prevents DELETE committing through that read. A timeout rolls back the step and loop.ts breaks for that candidate, so it cannot erase the chat behind the check. Even a timeout after the second sample needs the failure word, trigger evidence and intact chat to retry. Normal completion requires erasure and zero reports. Three misses fail.
- The earlier pre-report intact read moved to after the reply under the same hold. The fixture checks the initial state and the same deletion cannot commit in between. The other assertions remain or became stricter.

## Story checks

The chat baseline checks HTTP 200 and the exact ordered list of two ID/text pairs in cases 1, 2 and 9. The reverse call rings from L and D declines before chat.end. The route commits the terminal declined state, which has a null ended_at by design. Both call IDs are exercised at all three ages. At 47 hours reports sort L first and messages D first, matching each reporter to the other person's message. The second row applies to both block directions. The 73-hour comparison still compensates for 26 hours of aging.
