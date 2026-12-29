# T-052 S7 review at f6ddaec046fe1002442951395773ca0adb1993f9

The checkout was already clean and detached at the requested head. The old-versus-new comparisons substitute only the four changed files from 87863a8449e4d0b6095a4a6455e3e1e8fcc6475a while loading. All other sources match. The watcher witness loads test-s7-model.ts from S7a itself. The fixed stories select one existing story per fault. The model faults run all three model tests. Project names in the logs identify each case. marks.log records evaluated modules and observations.

## Reproduction in this worktree

Run each command separately in order. The cases and current groups deliberately contain failing tests. Inspect the named failure messages. The finish step drops only the assigned test databases. The scripts and this directory stay in place.

```sh
bash /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/read.sh
bash /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/baseline.sh check
bash /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/baseline.sh build
bash /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/baseline.sh tests
bash /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/faults.sh cases
bash /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/faults.sh earlier
bash /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/faults.sh current
bash /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/inspect.sh
bash /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/baseline.sh finish
```

## Evidence

Shared build and typecheck passed. All 14 baseline tests passed in 114.57 s. The three groups use the same slot b lock, at most two workers and the assigned port 5433 test database. No full suite or lint run.

| Case | Evidence |
|---|---|
| 2190 | old-do passed. new-do failed at the idle-error alarm. Both logged P0001 after two. The queued variant below escapes both. |
| 2194 | old-missing passed with both the usage error and missing fixture. new-missing and new-pending failed at the new status check before deletion with undefined and pending. |
| Earlier coverage | new-end and new-chain failed on forbidden accounts.receive_calls, new-latest on not emptied by hour 72, new-used on used was not raised. |
| Transaction controls | new-audit recorded I on a fresh client. PostgreSQL refused an internal COMMIT in a transaction with 2D000. Savepoint recovery succeeded. A failed deferred COMMIT caused a snapshot. Parallel SELECTs still cause the known 2192 alarm. |
| Conservative alarm | old-idle passed despite a caught SELECT 1/0. new-idle stopped at the idle-error alarm with SQLSTATE 22012 caught. This is the explicit rule in repair §1. No such alarm in the healthy run. |
| Clock | new-audit checked 33 application tables against pg_trigger. Both row and truncate trigger flags were A on each. Replica TRUNCATE and UPDATE were logged. The clock pool showed an empty setting after commit, the separate app connection showed null during a local exemption, and rollback cleared the local flag. new-clock changed receive_calls inside move and failed the non-time snapshot check. |
| Precision | new-audit checked an unchanged value and an UPDATE on an empty table, both with no entries. The line is NOT NULL. DELETE and INSERT yielded null onward and both failed onlyTheLine. Two updates in one transaction gave true then false. A further 1 µs rewind failed Model.judge at forbidden erase_line.line. |

The clock exception relies on the test harness alone setting s7.moving. It does not authenticate the writer. Only move sets it in this tree, on a dedicated eyes client between BEGIN and COMMIT or ROLLBACK. clock's empty journal checks for other transactions. move separately compares the final non-time contents. Neither establishes every intermediate write inside the exempt transaction.

The strict Date.parse comparison in test-s7-model.ts:162 rejects rewinds within a millisecond and can also reject a tiny forward change. The millisecond equality at s7-model.test.ts:156–159 is backed by the complete snapshot comparison at test-s7-world.ts:110. The five-minute tolerance at line 164 checks proximity to the target. s7-worlds.test.ts:56 still rounds displayed times to hours (2143). None of these replaces the journal's per-update ordering check.

## F-T-052-2190

The new status read at test-s7-model.ts:330 runs when client.query is invoked. The installed pg client queues the query if another query is in flight. It updates _txStatus on ReadyForQuery before draining its queue. A COMMIT that fails the deferred file_bytes foreign key emits no command completion and returns the connection to idle. The next DO can now commit internally despite the stored T. When that DO raises it has no completion tag either. The branch at line 344 skips the alarm.

old-queued and new-queued both passed the opener story. Each logged T, 23503, P0001, 24 committed receive_calls changes and final I. A short delay before the first change lets the preceding snapshot finish. The normal successful COMMIT control (new-normal) produces a tag and the watcher stops. The failed COMMIT followed by SELECT (new-control) passes with zero changes. This is the original missed-commit defect under a different submission order. The ordinary job did not exercise this pattern.

Serialize each client's query and its observation before installing the next listeners and sampling status. Alternatively fail closed if a second request overlaps. Retain the successful, failed, and savepoint controls.

The direct s7a-witness in queued.txt requires no timing delay. It recorded transaction IDs 6290133 and 6290134 with values 1 then 0, but only two ordinary snapshot notifications. It failed at “two internal commits escaped the watcher”. This remains F-T-052-2190. No duplicate ID was assigned. A caught idle error is intentionally conservative under the brief and is recorded as a limitation.

## S7b controls

All 12 tests in earlier.log passed. In current.log the eight unaffected examples passed. The four seed 1 runs failed on the intended journal assertions. new-replica showed 12 account changes at step 79. new-probe showed 12 at step 25 on the ended pair's PUT call-consent. new-micro800 recorded .902900 to .902100 and new-micro1 recorded .825900 to .825899. Each rejected one backward entry at step 79. No timeout or unrelated failure.
