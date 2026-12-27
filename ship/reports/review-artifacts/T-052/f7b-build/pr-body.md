# T-052 F7 timestamp fixture follow-up

The fixtures subtract the same interval from the existing endpoints and related history, preserving the intervals between closure, suspension, deletion request, and the chat that preceded them. A second aging step shifts the previous history by the extra elapsed time. HTTP response expectations are the original ones, with the same timestamp offset applied when comparing restored chat and friendship responses.

The old clock helper also created a friendship before the accounts and accepted request that produced it, because its call warm-up helper backdated only the friendship. The revised clock fixture creates the friendship and its messages through HTTP and then ages them together. Deletion deadlines and the lost-answer window now keep their original offsets from `asked_at`. Existing report copies age with their source messages so their evidence timestamps still agree.

The test comments identify the immutable timestamps left untouched. `staff_log_no_change` protects staff audit history, and `talk_requests_guard` protects the terminal practice request used in case 8.

## Clean runs

Both files passed all 22 tests on each of three runs, with one worker and filesystem module caching disabled. The runs took 38 to 47 seconds each. Workspace typecheck, Yaarian lint, and the Git whitespace check passed. The full suite was left for the orchestrator.

## Fault proof

The fault runs disable Vitest's filesystem module cache. Each `fault-N.loaded` marker records execution of the changed module. Each `fault-N.log` records the assertions from the targeted run.

| Fault | Red assertion | Green controls |
| --- | --- | --- |
| 1. Treat `barred_at` as a permanent end | Bare suspension erased the chat. | |
| 2. Use the earlier suspension timestamp for deletion while suspended | Erasure ran while the deletion was only 47 hours old. | |
| 3. Omit the block time from the report cutoff | L's call report returned `204` after the block passed 48 hours. | |
| 7. Limit the returning job to one candidate | One due chat remained intact. | |
| 11 (a). Omit both `asked_at` checks from `endedForGoodAtSql` | Deletion while suspended left the chat intact at 73 hours. | Active deletion and staff close each still have `closed_at`. |
| 12 (b). Omit both `closed_at` checks from `endedForGoodAtSql` | Same-phone replacement left the chat intact at 73 hours. | Active deletion and staff close each still have `asked_at`. |

All six source edits were restored after their respective runs.

Pushed `b73733e8533d249c0caef0c2df633a5a543c33b6` to `agent/T-052-f7-independent` and verified that the working tree is clean. The dedicated loopback database `yaarian_f7_test` was dropped and verified absent.
