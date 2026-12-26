# J3i: one more very small repair of the lock scan and the shutdown test (T-051, D-562, question 58 (a))

Part of: the server for the first small test (`docs/project-map.md`). Branch `agent/T-051-j3f-small-tests`, on its head `7fae2485a0c1acac801ed3827c88445f75e53bdb`, in the worktree you are started in. Results of both reviewers, read only, in the main checkout `/home/fraz79/projects/paseo-trial-repo`: `data/reviews/t051-j3h-{o,s}.json`; probes in `ship/reports/review-artifacts/T-051/{j3h-o,j3h-s}/` (`j3h-s/scan.mjs` and `scan.log` show the cases). Read `PROJECT.md`, `docs/lessons.md` Parts C and D.

The running server does not change. This touches ONE place of the lock scan (a test tool) and two test files.

| Id (F-T-051-) | What must be true |
|---|---|
| 560 = 550 (MAJOR) | `src/lock-sites.ts`, `mentionsTable`: every literal is read twice, with its SQL comments and without them (`unescaped` alone, and `unescaped(stripSqlComments(sql))`), and a hit of either reading counts. So a `--` or `/*` inside a quoted value cannot hide a statement, and a comment cannot either. The rules that use the hits stay as they are. Tests in `lock-sites.test.ts`, for `invitations` AND `account_erasures`: `SELECT '--'; DELETE FROM <table>`, `SELECT '/*'; DELETE FROM <table>; SELECT '*/'`, `DELETE FROM <table> WHERE note = '--'`, and `UPDATE <table> SET note = '--' ...` on one line. The eight cases of 530 stay green unchanged. The real files stay at 69 lock sites and 0 violations; if not, stop and show me which |
| 551 | A test that holds that the reading without comments is needed: in `auth/small-clean.ts` an `UPDATE account_erasures` whose words `FOR UPDATE SKIP LOCKED` stand only in an SQL comment (both kinds of comment) is a violation. Fault: only the reading with comments: red |
| 561 | `index-shutdown.test.ts`, the silent case: the test knows that the database really went silent. The proxy counts what it holds back after `silence()`, on a connection that was open at that moment, and the test expects at least one. Fault: without `proxy.silence()`: red |
| 562 | the same test: when the preload file cannot be written, the first error is the one that is reported, and the folder is gone afterwards. `unlink` of a missing file is no error, any other error of the clean-up is not swallowed, and the folder is tried in every case. Fault: a failing `writeFile`: the reported error is that one, and no folder is left |
| 563 | the same test: the limit from the signal is only a guard against hanging. `SIGNAL_EXIT_LIMIT_MS = 40_000`, the limit of each test wide enough for start and exit (90 s), with one short comment why: maintenance may be in the middle of a query of up to 12.5 s. The limits measured from the end of `app.close()` stay exactly as they are |

Not to be repaired: 553 (two clocks, very rare); a plain `INSERT` in `auth/small-clean.ts`; the words of a lock inside a quoted value.

**First commit:** red tests of 560. Then the repair and the rest. No other older test is changed.
**Faults, one by one,** file cache of vitest off (`fsModuleCache: false`), each proven loaded by a mark in a file, in a table: only the reading with comments; only the reading without; no `proxy.silence()`; a failing `writeFile`; the fallback of 5 s; no fallback. "Not run" is an honest answer.
**Size:** at most 6 product lines, only in `lock-sites.ts`; past that stop and ask.
**Test database:** `yaarian_j3i_test` only, on 127.0.0.1, dropped by its full name at the end.
**Checks and rules:** exactly as in `j3h-brief.md` beside this file, with `YAARIAN_TEST_DATABASE=yaarian_j3i_test`. The full suite is mine. Put several checks into one script and say in each request what it touches.
**End:** a table of the five rows with file and line, the fault table, "not verified" first, and the full head. Push to `origin agent/T-051-j3f-small-tests`.
The change is small and complete here: no read-back, start now.
