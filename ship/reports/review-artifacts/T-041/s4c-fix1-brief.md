# T-041 S4c, fix pass 1

You know this slice; no read-back. Branch `agent/T-041-s4c-attendance`, start from `de34b581`, new commits only.
Fresh Opus FAIL: 901 MAJOR; 904, 905, 909, 910 MINOR. In the main checkout: `data/reviews/s4c-opus-r1.json`; tests in `ship/reports/review-artifacts/T-041/s4c-opus-r1/` (`zz-r1.test.ts`, `extra-cases.ts.txt`). First commit the reproductions as failing tests.

1. **901 (MAJOR):** the record may cost an allowed join only a short moment: `SET LOCAL lock_timeout` of 250 ms inside the savepoint, and a short statement time-out with it if a slow statement can do the same; afterwards the transaction has its old limits again (say how: the savepoint's roll-back restores them, a release does not). Tests with both locks: the person stays, the join is answered in under a second, one log line, no row.
2. **904:** the same short limit for the leave, so that waiting leaves never fill the pool that the joins use. Test with six leaves and a friend's join.
3. **905:** the closing pass runs also when an earlier maintenance step fails, if that is one or two lines in `app.ts` without changing the other steps; otherwise only the sentence in the text: an open row means "does not count", never "still talking" (for S6).
4. **909:** the two missing tests of the memory.
5. **910:** the README and `docs/join-check.md` say in two sentences what `attendance_unwritten` and `join_refused` mean and what an operator does. For a leave of a friend call the line should not appear at all, if the code can tell cheaply; if not, say it there.
6. Also into `docs/join-check.md` (D-354, backlog): LiveKit keeps one queue for each room; an event that we answer 503 holds up those behind it.

Checks as before in single files, the comparison of friend calls, typecheck, lint, `bash scripts/check.sh`; at most 2 workers; no second full run. Push once; text up to date. Commands as in D-331. A blocked git command: report the code and wait. No `git fetch`, no install, no `shipctl report`. Finish with a short message: head, results, open points.
