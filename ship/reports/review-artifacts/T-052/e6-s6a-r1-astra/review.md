# T-052 E6 S6a, independent Astra review, 2026-12-28

**S6a1 PASS** `96d00d4ce51a674bdd2295e6eb530c913b82f40b` on `3856cd4b56bcc3e18e2bb9003c564bb0c5cfb4f4`

- F-T-052-1560 MINOR, new, open, [ordinary mistake] — No test protects a second eligible friendship from deletion by the first step.

**S6a2 PASS** `be5f65ddb667abc1edb3946ce528f59356a1f28c` on `96d00d4ce51a674bdd2295e6eb530c913b82f40b`

- F-T-052-1580 MINOR, new, open, [ordinary mistake] — A stale invitation belonging to someone else can block completion in a green mutant.
- F-T-052-1581 MINOR, new, open, [ordinary mistake] — The friendship fixture can register an unbounded number of accounts.

No gating defect found. The findings concern tests. I reviewed the production changes and contracts before consulting the first review and did not repeat its three points. The two result JSON files give locations and reproductions. All files named below are in `data/t052-s6-a/` unless otherwise indicated.

## Independent evidence

- S6a1, bare.txt and bare.log. Three probes passed. Checked 16 status pairs in each of three block configurations (none, one direction, both) with a third erased profile. Removed friendships stayed until one of their own profiles was erased. An uncommitted profile update on another connection was insufficient. With two eligible friendships, deleting one left the other. No table still held the first friendship id. A nonzero generation alone held a pair. At the deletion I saw two shared advisory locks and one exclusive. Message read and send, consent PUT, call create, call GET and token POST returned matching 404s before and after deletion.
- S6a2, finish.txt and finish.log. Three probes passed. A real request for friendship paused before its first shared account lock, resumed after the target was deleted and stamped, returned 404. Two real account deletions ran concurrently. Both exclusive account lock attempts from another connection failed during the bare DELETE. Stamping one left the other unstamped. A whole-schema search found only accounts, account_erasures, reports and the expected block. The retained report had the original caller and kind. As in the submitted tests, SQL aged the histories and stood in for missing S3 cleanup.
- Clock reversal. A concurrent uncommitted hash removal did not allow the stamp. I moved both occurrences of statement_timestamp() in the actual UPDATE back two minutes via a test connection wrapper. An invitation previously 25 h 1 min overdue then fell within the exception by one minute at the stored stamp. The step completed once. Retrying at the original clock returned already_done. No adjustment to the machine clock. This confirms a point-in-time result, including the possibility that a newer action bears an earlier wall time.
- writers.txt and writers.log. A second connection tried both exclusive account keys and the exclusive pair key after real INSERTs but before commit. None was free for friend requests, friendships, messages, consents, calls or participant mappings. The receipt held the deleting person's account key. The simulated media provider returned no room, so the token attempt reached participant insertion twice, then answered 503. This checked locks during the write, not successful token issuance.
- plan.txt and plan.log. Replayed the actual UPDATE with EXPLAIN ANALYZE inside rolled-back savepoints, generic and custom prepared plans. About 82,000 new rows counting triggers and call references, including 40,000 messages, 4,000 removed friendships, 6,000 calls and 6,000 participants. All activity concentrated on two unrelated people. Empty tables used sequential scans. After loading with old empty-table statistics both modes used all six new indexes with conditions. After ANALYZE, both chose sequential scans in this highly skewed fixture. Execution was 6.09 and 6.48 ms respectively after ANALYZE. Actual step times on fresh targets were 8.06 ms small, 7.92 ms loaded, 23.60 ms analyzed. This sample does not establish a worst-case runtime or guarantee index use.
- The submitted tests additionally exercise both orders, simultaneous attempts, a stop after each successive statement through COMMIT on the successful paths, simulated unfriending, report and block interleavings, suspended deletion and every direct column in the map. The stop harness injects exceptions following successful queries. It does not kill a backend or test every failure branch.

## Faults

Each transform ran separately in memory, with the module's LOADED output recorded. No source patch was left. Green means a planted fault escaped the submitted tests.

| Fault | Submitted tests | Independent check |
|---|---|---|
| unrelated, require a profile outside the pair | 2 red | |
| otherpair, remove the friendship id restriction | 16 green, rerun otherpair2.log with marker | sibling test red in otherpair-probe.log |
| waits, call an already missing pair deleted | 1 red | |
| wrongside, count callee twice | 1 red | |
| globalcode, any linked overdue code blocks everyone | 30 green | other owner red in globalcode-probe.log |
| allaccounts, remove the account id restriction | 1 red | 2 red in allaccounts-probe.log |
| barred, require closed status | 1 red | |

A separate deterministic input in edge.mjs demonstrated the fixture loop (edge.log). The 65th extra registration was refused by the probe to bound the run. It caused the fixture's response parser to fail at the loop. No change to the loop was made.

## S6a1 review questions

1. The preliminary read supplies ids for the locks. Only the DELETE makes the decision. Its condition correlates profile_erased_at with f.account_a or f.account_b. Neither dates nor block direction nor status alone suffice. The profile step is the only production writer of that non-null mark. I found no path clearing it, losing id or line_id, or deleting blocks here. On a concurrent profile commit this step can conservatively wait one turn.
2. The chat step clears the four opener fields in the statement that sets chat_erased_at. No writer restores them. The DELETE also excludes messages, every S4 table, five nullable fields and four counters. It checks actual remaining work even after an incomplete S4 run. S5 covers friend calls. Migration 026 ties a non-null friendship id to kind friend. Participants, cleanup and provisioning depend on calls. Attendance points at call_refs but join-check only creates it for practice. Pending inbox work seen by S5 holds the call. A subsequent webhook follows the dead-room path using call_refs. The retained report copies, blocks and account shells survive. Staff check the relationship first and then the erased flag across lines, so can still ask cannot_tell and report not_stored.
3. Shared account keys in sequence order then the exclusive pair key serialize membership and ordinary keyed pair actions. The DELETE takes the row and checks child references. No cascading key from friendships. S5 takes just the pair key. Chat cleanup updates only an unstamped chat. The era barrier locks friendships EXCLUSIVE first, the notice worker only updates existing notices under its notice lock, and neither can repopulate a bare pair. I agree with the existing clarification on the comment. No need to take the era row here.
4. The keyed friendship check reads again after locking and handles absence. Warm-up re-reads, confirmation handles a missing row, and call/token paths require a call. Chat delivery reauthorizes, notice authorization refuses a missing notice, and friendshipPushEligible requires a matching live friendship. An already queued acceptance hint can be stale under the documented best-effort delivery model. No permission follows from the hint.

## S6a2 review questions

1. The map supplies both sides of calls, friendships, friend requests and talk requests, plus the direct account keys on messages, sessions, participants, attendance, consents, owners, invitations, files and file_days. Operations depend on writers then owners, pair_notice on friendships, file_bytes on files. These links are non-null. Migration 040 restricts opener_asked_by to one of the two accounts. The receipt check takes any sign-in hash, and 038 couples its expiry to the hash. The profile values have the 044 constraint. Preserved report facts, shell, restrictions, blocks, staff audit and receipt are intentional.
2. Production sessions are inserted only with a fresh account. Renewal updates an existing row. The development seed can create a sample session and is outside the production guarantee. Membership rechecks active users under the account and pair keys. Chat and consent writers require the open pair. Call creation and practice requests recheck under keys. Token and practice join use lockCall with account keys through the write. A late leave only updates. The deletion receipt is written under the account key. Staff closure creates no sign-in hash. No file kind is enabled and any future writer must take the account key. A direct uncoordinated INSERT is outside this guarantee. READ COMMITTED does not on its own protect a negative count.
3. A staff code may be linked to the latest closed account while staff hold an earlier account's key. A fresh code is explicitly permitted. Only expiry strictly more than 25 hours before the UPDATE counts. A code can age after completion and is then for small-clean. The account stamp proves the count as of the write. It does not certify future cleanup health. Room work is covered as described above.
4. A profile mark makes every remaining friendship of that account visible, even one waiting for a prior step. Physical deletion removes that work. The account remains visible from the profile mark until the stamp. There is no second due-time filter that could hide a stranded row. S3, S6b, practice and file cleanup are external dependencies. At these heads alone a request can intentionally keep finish waiting. No scheduler or end-to-end deadline proof is supplied by these PRs.
5. Migration 047 creates just six single-column indexes. The test looks for a valid non-partial leading column and singles out invitations.after_account_id for the small whole-table read. A plain CREATE INDEX can block writers on populated databases. The test checks index structure, not planner choice.
6. The step results use the affected row count and commit through transact. On a zero count the extra read distinguishes waits from no row or already done. Neither performs a second write. S6a1 has no clock expression in the DELETE. S6a2 uses the same stable statement time for the stamp and code test. A backward jump can give a wall-clock value earlier than profile_erased_at. No ordering of those two timestamps is enforced or used to justify completion. After a lost COMMIT answer, the successful write is visible to the next run.


## Commands and limits

Worktree only. Detached with git switch --detach using each full head above in stack order. Ran npm run build in projects/yaarian/packages/shared once on S6a1 before tests. On each head, npm run typecheck in services/backend and npm run lint in projects/yaarian both exited 0 (types1.log, lint1.log, types2.log and lint2.log). Both git diff --check comparisons passed.

Vitest commands below are relative to projects/yaarian/services/backend. Logs were separate fresh files. First local attempt on last-step.test.ts hit sandbox EPERM before DB setup, so database tests ran with permission. No dcg block.

- S6a1 wide1.log, 88 files passed and 1 failed, 1,292 tests passed including the 16 new tests. app-wiring.test.ts built its own config omitting the test database setting. Startup ran migrate on the local default database before consent_era_behind stopped the test. I cannot establish whether there were any pending migrations there. I reported this and did not inspect or alter that database to resolve it. The orchestrator traced the era to another branch. With only the test config directed at the assigned database by isolate.mjs, the test passed on both heads (wire1.log, wire2.log). The second wide command excludes it.
- No full backend, mobile, CI, live media or real push run. No real clock change or recovery from a server crash. I did not exercise every writer dynamically, including practice joins, v3 ordered writes, file writes, the seed script and every staff code race. No 046 restack, multi-million-row load, scheduler, production migration or proof of the 30-day deadline. S6b owns scheduling and the clock-stop policy. No source edits, installs, commits, branches, pushes or cleanup. Scratch and assigned databases retained as requested.

- S6a2 wide2.log, 89 files passed and 1 failed, 1,338 of 1,339 tests passed including all 46 last-step tests. The sole timeout was in afterEach at src/staff/codes.test.ts:41 during TRUNCATE. The file passed alone, 14/14 (codes-rerun.log, same Vitest options with src/staff/codes.test.ts only). Classified as load given the concurrent matching failure on another slice and both passing in isolation. The separate app-wiring test passed. Neither wide run was fully green on its first attempt. Final git status clean, detached at be5f65dd.

### Reproduction commands

S6a1, wide command with the added exclusion for safe replay. For replay, exclude app-wiring.test.ts as on S6a2 and run the isolated command separately.

```sh
YAARIAN_TEST_DATABASE=yaarian_t052s6aa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 src/safety src/staff src/lock-sites*.test.ts src/auth/small-clean*.test.ts src/files-off.test.ts --exclude src/safety/erase/app-wiring.test.ts
YAARIAN_TEST_DATABASE=yaarian_t052s6aa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --silent=false --config ../../../../data/t052-s6-a/isolate.mjs src/safety/erase/app-wiring.test.ts
PROBE=bare YAARIAN_TEST_DATABASE=yaarian_t052s6aa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --silent=false --config ../../../../data/t052-s6-a/probe.mjs src/safety/erase/last-step.test.ts -t Astra
FAULT=unrelated YAARIAN_TEST_DATABASE=yaarian_t052s6aa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --silent=false --config ../../../../data/t052-s6-a/faults.mjs src/safety/erase/last-step.test.ts
FAULT=otherpair YAARIAN_TEST_DATABASE=yaarian_t052s6aa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --silent=false --config ../../../../data/t052-s6-a/faults.mjs src/safety/erase/last-step.test.ts
FAULT=waits YAARIAN_TEST_DATABASE=yaarian_t052s6aa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --silent=false --config ../../../../data/t052-s6-a/faults.mjs src/safety/erase/last-step.test.ts
PROBE=bare FAULT=otherpair YAARIAN_TEST_DATABASE=yaarian_t052s6aa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --silent=false --config ../../../../data/t052-s6-a/faults.mjs src/safety/erase/last-step.test.ts -t Astra
```

S6a2

```sh
YAARIAN_TEST_DATABASE=yaarian_t052s6aa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --silent=false src/safety src/staff src/lock-sites*.test.ts src/auth/small-clean*.test.ts src/files-off.test.ts src/talk-schema.test.ts --exclude src/safety/erase/app-wiring.test.ts
YAARIAN_TEST_DATABASE=yaarian_t052s6aa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --silent=false --config ../../../../data/t052-s6-a/isolate.mjs src/safety/erase/app-wiring.test.ts
PROBE=finish YAARIAN_TEST_DATABASE=yaarian_t052s6aa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --silent=false --config ../../../../data/t052-s6-a/probe.mjs src/safety/erase/last-step-finish.test.ts -t Astra
PROBE=writers YAARIAN_TEST_DATABASE=yaarian_t052s6aa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --silent=false --config ../../../../data/t052-s6-a/probe.mjs src/safety/erase/last-step-finish.test.ts -t Astra
PROBE=plan YAARIAN_TEST_DATABASE=yaarian_t052s6aa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --silent=false --config ../../../../data/t052-s6-a/probe.mjs src/safety/erase/last-step-finish.test.ts -t Astra
FAULT=wrongside YAARIAN_TEST_DATABASE=yaarian_t052s6aa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --silent=false --config ../../../../data/t052-s6-a/faults.mjs src/safety/erase/last-step-finish.test.ts
FAULT=globalcode YAARIAN_TEST_DATABASE=yaarian_t052s6aa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --silent=false --config ../../../../data/t052-s6-a/faults.mjs src/safety/erase/last-step-finish.test.ts
FAULT=allaccounts YAARIAN_TEST_DATABASE=yaarian_t052s6aa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --silent=false --config ../../../../data/t052-s6-a/faults.mjs src/safety/erase/last-step-finish.test.ts
FAULT=barred YAARIAN_TEST_DATABASE=yaarian_t052s6aa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --silent=false --config ../../../../data/t052-s6-a/faults.mjs src/safety/erase/last-step-finish.test.ts
YAARIAN_TEST_DATABASE=yaarian_t052s6aa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --silent=false --config ../../../../data/t052-s6-a/edge.mjs src/safety/erase/last-step-finish.test.ts -t 'friendships.account_a'
PROBE=finish FAULT=globalcode YAARIAN_TEST_DATABASE=yaarian_t052s6aa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --silent=false --config ../../../../data/t052-s6-a/faults.mjs src/safety/erase/last-step-finish.test.ts -t Astra
PROBE=finish FAULT=allaccounts YAARIAN_TEST_DATABASE=yaarian_t052s6aa_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=2 --silent=false --config ../../../../data/t052-s6-a/faults.mjs src/safety/erase/last-step-finish.test.ts -t Astra
```

The original S6a1 wide and bare commands lacked --silent=false, as did the first three fault runs. The second otherpair run enabled stdout for proof of loading. Fault logs use the fault name, and combined probes use the suffix -probe.
