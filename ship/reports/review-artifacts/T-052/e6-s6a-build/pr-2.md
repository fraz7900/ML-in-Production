# feat: stamp erased_at only when nothing is left of the account, used by nothing yet (T-052 S6a2)

Branch `agent/T-052-s6a2-finish`, head `be5f65ddb667abc1edb3946ce528f59356a1f28c`, stacked on S6a1 (`96d00d4c`).
342 added lines, 4 removed. Critical area: `safety/**`, `auth/**`. Adds migration `047_account_reference_indexes.sql`
(046 belongs to S3).

## What it does
`finishAccountStep(pool, accountId)` sets `accounts.erased_at` in one `UPDATE`, under the account key, that asks:
profile erased, `erased_at` empty, and nothing left. It answers `erased`, `waits`, `not_due` or `already_done`.

"Nothing left" is made from the erase map: every table with the word "goes", by each of its keys to `accounts(id)`,
and the receipt's sign-in hash while it stands, expired or not (F-T-052-941). One exception, by name: a returning
person's invitation code counts only when it ended over 25 hours ago (F-T-052-906, 940), which means the small clean
has fallen behind. Room work and inbox rows need no question of their own: the rows hold their call, and a call that is
there counts. `accountEraseWorkSql` is exported for S6b. No caller in `src/`; `ERASING=all` stays refused.
T-056 B2 must take the account key before a file kind is allowed.

The red commit (`c8f0d807`) was red only because the two exports were missing. The planted faults carry the proof.

## Planted faults (each alone, `--no-fsModuleCache`; all red)
| Fault | Red test | Message |
| --- | --- | --- |
| one table (`call_attendance`) missing from the count | does not finish while call_attendance.account_id names the account | 'erased' to be 'waits' |
| count asked before the `UPDATE` | asks inside the statement that stamps | 'erased' to be 'waits' |
| every code excepted | invitations column; code ended 26 hours ago | 'erased' to be 'waits' |
| no code excepted | code still in its time; code just ended | 'waits' to be 'erased' |
| hash not asked | the whole way | 'erased' to be 'waits' |
| account key left out | past no writer | resolved 'erased' instead of rejecting |
| `erased_at IS NULL` left out | whole way; work named; twice at once; stop behind every statement | 'erased' to be 'already_done' |
| profile condition left out | names an account as work | expected 1 to be 0 |

The last one is caught by the work question only: the constraint `accounts_erased_check` already refuses the stamp.

## Can the count be true while a row of D is being written by a connection that began earlier?
The `UPDATE` sees what is committed when it starts. What keeps a later commit out:

| Table | What stops it |
| --- | --- |
| `sessions` | new sessions only for a new account id; renewal only updates; a deleted account never becomes active. Dev-only `seed.ts` can add one for a sample account without looking at status: nothing stops that |
| `friend_requests`, `friendships` (and the rows its triggers make) | account keys, then an active check read again under them |
| `messages`, `consents`, `consent_owners` | pair keys, then the open-pair check |
| `calls` | pair keys, then active checks |
| `talk_requests` | pair and talk keys, then the facts read again |
| `call_participants` | token mint under the call lock (account keys); its call counts as well |
| `call_attendance` | join check under the call lock. Its key is to `call_refs`, not `calls`: a later step that erases practice calls must allow for it |
| `invitations` | staff may hold the key of another account of the same line, so D's key does not stop it. Harmless: a new code is in its time and does not count |
| `files`, `file_days` | no writer in `src/` and no kind allowed yet. T-056 B2 |
| receipt hash | written by the deletion, under D's account key |

Reports are retained and not counted.

## Indexes for the count (migration 047)
Without them the count read six large tables whole. In the first measurement the real step took 237 to 482 ms at
500,000 messages, timed out once in three at 2.5 million and three times in three at 4 million. A timeout changes
nothing, so such an account would never finish.

Migration 047 adds `messages_by_sender`, `calls_by_caller`, `calls_by_callee`, `call_participants_by_account`,
`consents_by_account` and `consent_owners_by_account`. None of the six existed under another name or as the first column
of a key. It is here, and not in S6b, because on an empty database an index costs nothing to build, and on a full one a
plain `CREATE INDEX` blocks writers.

A new test holds it: every column the count asks, and `account_erasures.account_id`, is the first column of a valid,
non-partial index. The one exception, by name, is `invitations.after_account_id` (a code is deleted a day after it
ends). The other small tables already have one. Red first (`e1cb0732`, seven columns listed); planted fault: the
`consent_owners` index left out of the migration, red with that column.

One older test changed: `talk-schema.test.ts` lists the indexes of `calls`, so it has two lines more.

### Measured again
Same script and data shape: 1x is 500,000 messages, 200,000 `consent_ops`, 200,000 `call_participants`, 50,000
friendships; 8x is eight times that. `ANALYZE` run; local machine, database server not restarted; one run.

| | 1x | 8x |
| --- | --- | --- |
| `EXPLAIN`, new connection: planning / execution (ms) | 79 / 14 | 118 / 13 |
| `EXPLAIN`, five warm runs: planning (ms) | 0.4 to 1.4 | 0.4 to 2.2 |
| `EXPLAIN`, five warm runs: execution (ms) | 0.4 to 0.7 | 0.4 to 0.7 |
| Real step, three runs (ms) | 43, 11, 9 | 32, 6, 6 |

None of the six tables is read whole; each is an index-only scan. The sequential scans left are on tables that hold no
rows or one here (`call_attendance`, `files`, `file_days`, `friend_requests`, `talk_requests`, `invitations`,
`sessions`, `account_erasures`, `accounts`). No JIT or parallel plan in either measurement.

## Checks
- `src/safety`, `src/staff`, `src/lock-sites*.test.ts`, `src/auth/small-clean*.test.ts`, `src/files-off.test.ts`:
  90 files, 1323 tests pass.
- The tests that read migrations or schema, with `erase`: 50 files, 479 tests pass.
- Typecheck and lint pass. No full backend run.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
