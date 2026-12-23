# T-041 S4d, fix pass 1

You know this slice; no read-back. New commits only: `agent/T-041-s4d-occupancy` from `dafdbb04`; `agent/T-041-s4d-config` takes it in by a merge.
Fresh Opus: loop FAIL (841 MAJOR, 842 to 847 MINOR), config PASS (848 MINOR). In the main checkout: `data/reviews/s4d-opus-r1.json`, `s4d-config-opus-r1.json`; tests in `ship/reports/review-artifacts/T-041/s4d-opus-r1/` (`races.test.ts`, `no-db.test.ts`, `mutants.mjs`). First commit the reproductions as failing tests.

1. **841 (MAJOR):** while a look is on its way, EVERY allowed join marks the call, whoever the last look showed; the mark is judged against a look that was asked after it. The reviewer's direction (empty `shown` when the look starts) is a good one. Think the other orders through as well and test them: a join allowed before the question, between question and answer, between answer and lock, while the lock is awaited; of A, of B, of both. None of them may end a call with two people in it.
2. **842:** the age of the last look counts from the question, not from the answer; at most 3 s.
3. **844:** when the server closes, no new question and no new end starts; only what is on its way is awaited (at most one answer time). Test with 48 hanging rooms.
4. **846:** a pass without accepted calls changes neither state. A call row that was locked is not "LiveKit failed": a code of its own, or no line; say which.
5. **845:** the three missing proofs; the test "an hour of errors" looks every 9 s, so that it proves what it says. **848:** a test that the flag off means that LiveKit is never asked, and one that nothing is asked after `close()`.
6. **847:** the text as the reviewer measured it.
7. **843:** nothing to build. Put the case into the text and, as one line, into the table of section 4.5 of the design (send me the line; I change the design): somebody who comes back again and again for less than 3 seconds does not save the call. It must be decided before the app learns to rejoin.

Checks as before (loop, config, join, sweep, webhook and scan files), typecheck, lint, `bash scripts/check.sh`; at most 2 workers. Push each branch once; text up to date. Commands as in D-331. A blocked git command: report the code and wait. No `git fetch`, no install, no `shipctl report`. Finish with a short message: both heads, results, open points.
