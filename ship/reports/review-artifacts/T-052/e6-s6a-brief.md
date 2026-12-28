# T-052 E6 part 2, slice S6a: the last step of an account's erasing

S6 of the design is cut in three, each with its own review: **S6a** (this one) the last step itself, called by nobody; **S6b** the loop, the
words, the command and `ERASING=all`, which lands last of all; **S6c** the tests that reviews of the earlier steps asked for.

**Goal.** When all other steps are done with a deleted account D, two things are left: the bare friendship rows of D (who, since when, until
when), and the proof that nothing else is there. This slice deletes the first and gives the second: `accounts.erased_at`, set only when a
count over every table that must be empty finds nothing. **No caller in `src/`; `ERASING=all` stays refused.** Nothing can be undone after
this step, so its conditions stand inside the statement that deletes, never only in an earlier read.

**Base.** The four finished steps are not in main yet, each waits for its second review. They join without a conflict (tried 2026-12-28), so:
`git switch -c agent/T-052-s6a-last-step 4388550f1455b35c4ced7575abcd1376f2fe5636`, then one merge commit each, in this order:
`9378616eb92c4ff133825aa52eef09637aca84f5` (S2b and T4), `fada9b4e725cb9d490c8f169477f31b415619ee1` (S4),
`938cfa68522051c42415e83771f3d740f80777a6` (S5). A conflict: stop. Your base for counting lines is the last of these merges; name it in the
report. S3 (friend requests end) comes later; your step must be right with it and without it.

**Read first** (main checkout, read only): `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` Parts C and D;
`ship/reports/review-artifacts/T-052/e6-design.md` sections 5, 6 and 8; in `ship/decisions.md` the note "T-052 T4, first review PASS" (six
conditions) and "T-052 S6 is cut in three". Code: `src/safety/erase/{map,ended,chat-step,profile-step,consent-step,call-step}.ts`,
`src/staff/report.ts` and `src/staff/read.ts` (what staff conclude from a missing friendship), `src/lock-sites.ts`, migrations 042 and 044.

## What to build: `src/safety/erase/last-step.ts`
1. **`eraseBarePairStep(pool, friendshipId)`**, one friendship in one transaction, with the limits of the other steps (lock 250 ms, whole
   transaction 1 s), under `lockPairKeys(…, "exclusive")` as the consent step takes it. The `DELETE` itself asks **all** of this:
   - the profile of one of the row's own two accounts is erased (`profile_erased_at`); `closed_at`, `asked_at`, `removed_at` or the line are
     not enough;
   - the chat step is done (`chat_erased_at` set, no message left);
   - `consentEraseWorkSql` and `callEraseWorkSql` find nothing, asked of the rows, not of an earlier step's word (F-T-052-1320).
   The row of two people whose profiles are both there is never touched, also after a block or an unfriending. Results: deleted, nothing
   there, waits (something is left). `consent_writers` hangs on a row with `ON DELETE CASCADE`: nothing may go by a cascade that a step should
   have taken.
2. **`finishAccountStep(pool, accountId)`**, under `lockAccountForStatus`: sets `erased_at` in **one** `UPDATE` that asks: profile erased,
   `erased_at` empty, and nothing left. "Nothing left" is **made from the map**: every table with the word "goes" and a key to `accounts(id)`,
   by each such column. Results: erased, waits, not due, already done. It never empties or moves `erased_at` or `profile_erased_at`.
   - The expired sign-in hash of the receipt counts as left while it stands (F-T-052-941).
   - **Invitation codes (F-T-052-906, 940; this replaces the cap named on 2026-12-27):** a code for a returning person that is still in its
     time does not hold the end up. It holds only the id of the shell, which stays anyway, and it ends by itself. A code whose end is more
     than 25 hours ago does count: then the small clean has fallen behind. This exception stands by name, with its reason, in one place.
   - Room work and inbox rows need no question of their own here: a call with open room work is not deleted, and a call that is there counts.
     Say so in a comment if you find it true, and tell me if not.
3. **The map:** its comment about S6 becomes true. A test: every "goes" table is reached by the count through a key of its own, or hangs on a
   table that is reached and cannot outlive it. A new table that nobody reaches is red, with a message that says what to do.
4. Two pieces of SQL for S6b, exported and used by your tests: "this friendship has work for the bare step" and "this account has work for
   the last step". No queue, no loop, no log word, no command, no README.

The account row stays with `id`, `line_id`, handle and the rest of the shell. Block rows stay, in both directions. Reports stay.

About 260 lines with tests; past 350 stop and tell me the cut. Critical area: `safety/**`.

## Tests (red first, a commit of their own), each on real rows made by the real steps, not by SQL that only looks like them
- The whole way for D with a friend L: all steps in order, then both of yours; what is left of D is exactly the shell, the receipt, blocks and
  reports. L's other friendships, chats and calls are unchanged, row by row.
- Each condition of the `DELETE` alone missing: the row stays, "waits". Two living people, blocked and unfriended: stays for ever.
- Each "goes" table with one row of D, one after another: `erased_at` stays empty; the row away: set. Made from the map, so that a new table
  is asked by itself.
- D closed; D deleted while suspended (never `closed`); both of a pair deleted, in both orders and at the same time.
- Two connections, with a wait that `pg_blocking_pids` shows: a block, a report and an unfriending by L that meet the bare step, before and
  after it. No 500, no deadlock, nothing half done. The staff question of T4 asks as before, also between the two steps.
- A stop after every statement: the next run ends right. Twice at once: once done, once "nothing there" or "waits".
- Codes: valid, just ended, ended 26 hours ago. The hash: there and gone.

## Faults to plant, one at a time, `--no-fsModuleCache`, each proven loaded
Each condition of the `DELETE` left out (one by one); `profile_erased_at` replaced by `closed_at`; the key left out; the condition asked only
before the `DELETE`; one table missing in the count; the count asked before the `UPDATE` instead of in it; the exception for codes for every
code; the hash not asked.

**Checks:** `src/safety/**`, `src/staff/**`, `src/lock-sites*.test.ts`, `src/auth/small-clean*.test.ts`, `src/files-off.test.ts`, typecheck,
lint. No full run: I do that.

## Work rules
Section "Both" of `ship/reports/review-artifacts/T-052/e6-s1-t1-brief.md`, with these differences: scratch `data/t052-s6a/`; databases
`yaarian_t052s6a_test` and, made by the guard, `yaarian_t052s6a_guard_test`, both dropped at the end, each with one plain command, everything
written out; the trailer as my message says; `git push origin agent/T-052-s6a-last-step` without `-u`. Every log gets a new file name, written
out: never a redirect onto a file that exists, never a variable in one. No migration; if you find that you need one, stop. Do not squeeze
tests into long lines to stay under the limit.

**First** the read-back in five lines and, in at most 12 lines, what is unclear, with your recommendation. Then stop and wait for my go.
