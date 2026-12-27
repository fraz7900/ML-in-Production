# Replay: T-051 dress-fix5, Opus (O)

Head `2ab2f00a7529457ddfd85067dcb6ba60c10b4d44`. Run from the root of the worktree, with this folder at `data/dressfix5-o/` and
an empty `logs/` and `tmp/` in it. Everything is changed in memory only, with `--no-fsModuleCache`; each log says
`file_loaded=` / `fault_loaded=` and, when the planted code ran, `fault_ran=`, `stalled=` or `outside_holds`. At most two
workers (`ONE=1`: one). The database `yaarian_dressfix5o_test` is made by the tests; `node data/dressfix5-o/cleanup.cjs`
drops it. `old/`: the test files at `faa74ed4` (faa), `b07e5ae7` (b07) and `3087b4e9` (fix4), taken with `git show`.

`node data/dressfix5-o/run.mjs upgrade [name pattern]`. Numbers: red cases.

| Name | What is planted | faa | b07 | fix4 | head |
|---|---|---|---|---|---|
| `clean150` | a new request within 150 ms of an answer is cut (770) | 0 | 2 | 0 | 2, both at 0 ms |
| `cut500` | cut 500 ms after the first answer (762) | 2 | 1 | 2 | 3: both at 300 ms, the WebSocket at 0 ms too |
| `cut1200` (own) | cut 1,200 ms after the first answer | 1 | 0 | 1 | 1, the WebSocket at 300 ms |
| `idle200` (own) | cut if nothing is asked for 200 ms | 2 | 1 | 2 | 3 |
| `second180` | cut 180 ms after a second request | 2 | 2 | 2 | 4 |
| `reuse-stall600` (own) | no fault, 600 ms stand-still at the second request | 1 | 0 | 0 | 0 |
| `never-stall600-first` | no fault, 600 ms before the acceptance (771) | 1 | 0 | 1 | 0 |
| `never-stall600-0` | no fault, 600 ms from 0 ms on | 0 | 0 | 0 | 0 |
| `never-stall600-200` | the same from 200 ms on | 0 | 1 | 0 | 0 |
| `never-stall600-450` | the same from 450 ms on (775) | 1 | 1 | 1 | 0 |
| `never-stall600-accept` (own) | the same between acceptance and request | 0 | 0 | 0 | 0 |
| `early2200` | the server lets go after 2.2 s | 1 | 1 | 1 | 1 |
| `early450` | the server lets go after 0.45 s | 2 | 2 | 2 | 2 |
| `early2200-stall600-first` | both | 1 (`held`, not the fault) | 1 | 1 (`held`, not the fault) | 1 |
| `early2200-stall600-450` | both | 1 | 1 | 1 | 1 |
| `early2200-stall600-accept` (own) | both, the stand-still between acceptance and request (785) | 0 | 1 | 0 | 0 |

`early2200-stall600-0` is left out: where its stand-still falls, before or after the reading of the request, changes from run to
run (`lived=2201` or `2802`). `-accept` is the same with a fixed place.

`node data/dressfix5-o/run.mjs beside [name pattern]`: "three closings behind a yes".

| Name | What is planted | faa | b07 | fix4 | head |
|---|---|---|---|---|---|
| `none` | nothing | 0 | 0 | 0 | 0 |
| `short_yes` | the yes first waits 150 ms for a key of its own (776) | 1 | 1 | 1 | 0 |
| `short_yes-all-new` | the same, the whole file | | | | 0 of 32 |
| `no_keys` | a yes without its pair keys; this case never saw it | 0 | 0 | 0 | 0 |
| `hold1500`, `hold4500` (own) | (0, 0) held outside; after 4.5 s the case is tried again | 0 | 0 | 0 | 0 |
| `stall600`, `stall1500` (own) | stand-still while the yes is on its way | 0 | 0 | 0 | 0 |
