# Replay: T-051 dress-fix3, Opus (O), round 2

Head `b07e5ae7fdc798d7aa24ad4e42049eb51bca21c8`. Run from the root of the worktree, with this folder at `data/dressfix3-o/`
and an empty `logs/` and `tmp/` in it. Everything is changed in memory only, with `--no-fsModuleCache`; each log says
`file_loaded=` / `fault_loaded=` and, when the planted code ran, `fault_ran=` or `stalled=`. At most two workers. The
database `yaarian_dressfix3o_test` is made by the tests; `node data/dressfix3-o/cleanup.cjs` drops it (done).

`old/`: the test files as at `fcb7337f` (`upgrade-base` as at `faa74ed4`), taken with `git show`.

| Command (`node data/dressfix3-o/...`) | What it shows | Result |
|---|---|---|
| `run.mjs talk` | four lock faults in `src/talk`, four talk files old and new; and no fault | no fault: 141 green. `accept_no_keys` 4 / 4 red, `ask_no_pair_key` 5 / 4, `ask_no_talk_keys` 10 / 10, `end_row_first` 1 / 1 (old / new). 766 |
| `run.mjs random` | the one case that differs in `ask_no_pair_key`, 15 times | red now and then in both: 8 old, 5 new |
| `run.mjs more` | every reply 400 ms late; a create with a short wait of another kind | late: 0 / 9 red. Short wait: 15 / 5 red. 760, 767 |
| `run.mjs round1` | round 1's two cut faults, a late upgrade reply (400 and 200 ms) | cuts: 0 / 1 red each. 400 ms: 0 / 8. 200 ms: green |
| `run.mjs within` | 400 ms stand-still at 0, 100, 250 ms of every counted wait | 23 of 23 green each time |
| `run.mjs stall` | 0, 400, 600 ms stand-still in "the answer never goes out", at faa74ed4, fcb7337f and the head | only head with 600 ms is red. 765 |
| `load.mjs 2` | "no answer at all" ten times beside two busy processes on the same core | green, old and new |

Turns of 10 ms on a free machine: 30 = 306 ms, 50 = 508 ms, 100 = 1,018 ms, 350 = 3,564 ms.
