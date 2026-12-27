# Replay of the F7c delta review (T-052, O), head ebaf8a83

From the root of the worktree. Database `yaarian_f7co_test` (made when missing). Faults are planted in memory; no source file changes.

- F-T-052-870: `bash data/f7c-o/check.sh plain src/safety/erase/ended src/safety/erase/f6b-hold` (two red, no fault planted).
- F7 green: `bash data/f7c-o/check.sh plain src/safety/erase/f7-clock src/safety/erase/f7-pairs src/safety/erase/f7-story`
- Faults: `node data/f7c-o/run-faults.mjs r1 r2 r3 r4 r5 r6 r7 q1 q2 qa qb qp qq`; in the older tests: `--older r2 r4`.
  Results with times: `faults-result.txt`. One run at a time for the clock file: its races share one lock of the database.
- Writers of case 8 in an open chat: `check.sh probe writers.probe` and `writers2.probe`; answers in `probe-out.txt`.
  The two red "was off" cases of the first are my own preparation (no ring without consent); the second file asks them rightly.
- `check.sh typecheck`, `lint`, `clean`.

Read with care
- `scans.log` ran into my time limit (exit 124) without a red test; `scan-1.log` to `scan-6.log` ran the rest: 212 green.
- `r7` alone with case 5 was green twice and red once: 20 ms is sometimes long enough there. Case 4 "during" sees it by the 250.
- `--older` runs also show the guard of F-T-052-870 in f6b-hold as red; that is not the planted fault.
- Under load: `load-1.log` 01:31, `load-2.log` 01:32, two cores 01:35 (`two-cores-pairs.log`), races again 01:42 (`load-3.log`).
