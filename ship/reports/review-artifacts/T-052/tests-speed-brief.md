# Brief: tests that go red only because the machine is slow (T-052, small slice)

**Goal.** Six backend tests fail now and then when the computer or GitHub's machine is busy, and pass when they run alone. A red of that kind has just
cost us a whole round on PR #232. After this slice each of them is red only for a fault of the program, and **still catches the fault it was written for**.

**Larger feature:** none of its own; it makes every later pull request of the first outside test land without a false alarm. Read `PROJECT.md`,
`docs/project-map.md`, `docs/lessons.md` Parts C and D first.

**Branch:** `agent/T-052-tests-speed` from main `92439e08e825c68b55fb8ca9a276933ed88931bf` (the commit is in the repository; no fetch). Only test files and
test helpers change: **no product code, no limit of the product, no configuration, no workflow.** At most about 250 changed lines.
All paths are under `projects/yaarian/services/backend/src/`.

## The six
| Test | What went wrong |
|---|---|
| `staff/rest.test.ts`, "answers the last page of 800 barred people within half a second" | On GitHub the test's own LOADING (58,800 rows into `blocks`) ran into the database's statement limit (57014). The half second itself is a wall clock too. |
| `staff/codes.test.ts`, the clearing between tests (`TRUNCATE`) | statement or lock limit under load |
| `staff/command.test.ts`, the test around `COMMIT` | time limit under load |
| `admission.test.ts`, "P4 one viewer can repeatedly reacquire their slot after each exit" | time limit under load |
| `consent-ordering-migration.test.ts` | the 5 s of vitest under load; alone it takes 1.5 to 2 s |
| `build.test.ts`, the clean-up hook with 60 s written into it | dropping a database can take minutes on a slow disk |

## How
1. **First find the reason for each, with proof.** Make it red on purpose: a slow statement, a held lock, a lowered limit, whatever shows the same message
   as in the table. If you cannot make one red, say so; do not guess a repair.
2. Prefer, in this order: (a) ask for the thing itself instead of the time (for the 800: the plan or the number of rows and buffers read, `EXPLAIN (ANALYZE,
   BUFFERS, FORMAT JSON)`, or that the cost does not grow with the number of people; then a wide clock beside it is fine); (b) load the test's own data in
   pieces, or with the limit lifted for that one connection only (`SET LOCAL statement_timeout` in the test's own transaction); (c) a longer limit, with
   one line that says why that long.
3. **No assertion is dropped or made weaker.** For every one of the six plant the fault that the test was written for (for the 800: the query without its
   index or paging; for P4: a slot that is not given back; and so on) and show that the new test is red for it, with an AssertionError. Table: test, fault,
   red before, red after.
4. Do not touch `safety/erase/**` or `lock-sites*`: other slices are changing them.
5. If you see another test of the same kind while you work, list it; do not repair it.

## Proof
- Each file twenty times on the fast server, all green; once with the machine kept busy (two test workers of other files beside it), all green.
- The whole `src/staff`, `src/admission*`, `src/build.test.ts`, `src/consent-ordering*` green; typecheck; lint.

## Rules of work
- Database: the fast test server, `DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1
  YAARIAN_TEST_DATABASE=yaarian_t052sp_test` in front of the same command, never 5432. Run vitest from `projects/yaarian/services/backend`:
  `../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 <files>`. Drop your database, and `yaarian_t052sp_guard_test` if it was made, at the
  end: one plain command each, full name.
- Scratch `projects/yaarian/services/backend/data/t052-sp/` (make it in a command of its own first). Every log a NEW file name written out; no loops with
  log names, no heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, no `npx`.
- No fetch, install, container, pull request, other agents, `paseo`, `shipctl`. Push only your own branch, `git push origin agent/T-052-tests-speed`, when it is
  finished (and as a save after 30 minutes). No personal, cost or tester details in commits.
- dcg or a permission rule stops you: stop that step, report the code and the exact command, no other way round.
- Commits end with `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`.

**First** a read-back in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know), then stop and wait for my go.

**Finish with:** the full head, the lines, one sentence per test on what the reason was and what it asks now, the fault table, the commands with their
results, what you did not verify. Leave the scratch until I have copied it.
