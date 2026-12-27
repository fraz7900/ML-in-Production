# Replay: T-051 dress-fix4, Opus (O)

Head `3087b4e93a3bc3dd8c1b4c24268e12b778279564`. Run from the root of the worktree, with this folder at `data/dressfix4-o/`
and an empty `logs/` and `tmp/` in it. Everything is changed in memory only, with `--no-fsModuleCache`; each log says
`file_loaded=` / `fault_loaded=` and, when the planted code ran, `fault_ran=`, `stalled=` or `outside_holds`. At most two
workers. The database `yaarian_dressfix4o_test` is made by the tests; `node data/dressfix4-o/cleanup.cjs` drops it.

`old/`: the test files as at `b07e5ae7` (`-b07`) and `faa74ed4` (`upgrade-faa`), taken with `git show`.

| Command (`node data/dressfix4-o/run.mjs ...`) | What it shows | Red: faa / b07 / head |
|---|---|---|
| `upgrade` (first500) | the connection is cut 500 ms after its first answer | 2 / 1 / 2 (762) |
| `upgrade` (stall600-at-0, -200) | 600 ms stand-still, "the answer never goes out" | 0 / 1 / 0 each (765) |
| `upgrade` (stall600-at-450) | the same, beginning late in the pause | 1 / 1 / 1 (775) |
| `upgrade` (early2300, early2300-stall, early450) | the server lets go too early | 1, 1, 2 at all three |
| `closing "4500"` | (0, 0) held outside for 4.5 s: no fault, and a yes without keys | b07 / head: 0 / 0, and 2 / 2; only the head names `transactionid` |
| `closing "hold-1500-no_keys"` | the same fault, held 1.5 s | 2 / 2; only the head names `transactionid` |
| `closing hold-12000-new` | held longer than park waits | head 0 |
| `short short_clean` | a create with a short wait that leaves no lock | b07 / head: 5 / 0. `keeps only three creates` (not in the delta) red in 1 of 3 runs at the head |
| `short short_yes` | the same for a yes (accept-beside) | 12 / 1 (776) |
| `locks` | a create without its pair key; without its talk keys; an end that takes the row first | 5 / 5; 10 / 10; 0 / 1 (random rounds, untouched by the delta) |

With `FILES=routes` or `FILES=accept-beside,block-closing` in front, `short` and `locks` run in two lanes.
`end_row_first` ran on accept-beside and block-closing only.

Defined but not run: `hold-1500` and `hold-7000` without a fault, `hold-12000-b07`, `accept_no_keys` without a hold.
