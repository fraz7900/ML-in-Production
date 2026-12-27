# F7 review (O) at b73733e8: how to run it again

From the root of the worktree, with this folder at `data/f7-o/`, Postgres and Redis up on 127.0.0.1. Database `yaarian_f7o_test`
(made by the tests, dropped by `clean`). No tracked file is written: a fault is changed in memory while the file is loaded, and
the changed module writes a line into `marks.txt` when it runs. `git status` was clean after each run.

| Command | What | Result |
|---|---|---|
| `bash data/f7-o/check.sh green` | both F7 files, no fault | 22 passed, `green.log` |
| `... make`, then `... first` | probes P1 to P5, typecheck, lint | `probe-*.log`, `probe-out.txt`; `node data/f7-o/compare.mjs` groups P2 |
| `... faults` | o1 to o4 in both files, x5 in the story file | `faults-result.txt`, `fault-*.log` |
| `... older` | what stayed green: older tests, P4, P5, x5 six times | `jobs-result.txt`, `job-*.log` |
| `... load`, `... slow` | two cores, one core, the 300 ms pause | same |
| `... clean` | drops the database | |

Faults (`faults.mjs`): o1 erased too early, o2 never erased, o3 a block told from a deletion, o4 a banned person's chat lost,
x5 (extra) one side of the pair forgotten.

The faults and older tests ran side by side, each in a schema of its own, with a limit of 45 s so that a slow test does not look
like a caught fault. Every red is an AssertionError of the expected test, not a time limit. The clock file never ran beside
itself: its races use one advisory lock of the whole database.
