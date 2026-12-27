# T-051 dress fixes 2, Opus review (O), 2026-12-27

**FAIL** at `fcb7337f98e8c268fb970a8adc190ccf16e0f945`, base `faa74ed440f68e16ea6e5947b8979b98abc948d1`.
750, 731 and 740 fixed. Open: MAJOR F-T-051-755; MINOR 756, 757, 758. Findings: `t051.json`.

## Run

From the worktree root, Node 24.21.0, database `yaarian_dressfix2o_test` (made by the tests):

1. `node data/dressfix2-o/run.mjs` (about 9 minutes, two at a time): the whole of `src/upgrade.test.ts`, with
   `--no-fsModuleCache`, through `faults.config.mjs`. It changes `app.ts` in memory. `old` is the test file at `faa74ed4`.
2. `node data/dressfix2-o/repair.mjs` (seconds): the two cases of 755 with the repair in memory.

| Fault | Old file | New file |
| --- | --- | --- |
| none | not run | 36 passed |
| `left_timer`: an answered request cuts its connection 500 ms later | 2 red | **36 passed** |
| `short_keepalive`: an idle connection is cut after 100 ms | 2 red | **36 passed** |
| `slow_refusal`: every upgrade is routed 1.5 s late | 10 red | 2 red |
| `no_cut_behind`: an upgrade behind an unanswered request is not cut | 7 red | the same 7 red |
| no fault, process held up for 400 ms after each connect | 14 red | 1 red (757) |

| With the repair | Two cases of 755 |
| --- | --- |
| no fault | 2 passed |
| `left_timer` | 1 red (WebSocket) |
| `short_keepalive` | 1 red (kept-alive) |

Each log holds `fault_loaded=`, `file_loaded=` and, where a fault was planted, `fault_ran=` lines.

## Not run

- The README's `createuser` and `createdb`, and the call replies: judged by reading.
- The old file without a fault and without a hold-up.
- The whole file under load, README tests, lock scan, typecheck and lint: the orchestrator's.
- The builder's scripts; I read them and used none of their results.

## Cleaning up

`cleanup.cjs` dropped the database by its full name. No process of mine is left. The scratch stays until it is copied.
