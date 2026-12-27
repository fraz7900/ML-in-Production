# Replay of the Opus review (O) of K3s, 9d9016706dd0b33fe2c4f5d2b329000d98ed780f

From the root of the worktree, with this folder at `data/k3s-o/`:

`TSX_DISABLE_CACHE=1 node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3s-o/runner.mjs <job> ...`

A job is `<label>:<probe>:<-t filter>:<fault, faults with +, or at-commit>:<staff test files>`. `QUIET=1` leaves out the SAY lines.
The runner creates `yaarian_k3so2_test` on 127.0.0.1, runs at most two jobs side by side and drops it by its full name. File cache
off; faults and the base are planted while the module loads and leave a mark in `marks.txt`. No tracked file is changed.
`faults.mjs` reads the builder's faults from `k3s-build/` beside the brief (names with `b_`).

| Job | Expected |
|---|---|
| `clean::::k3s-menu` | 17 green |
| `notice:notice` | 28 green, 2 red: 856 and 858 |
| `people:people` | 12 green, 1 red: 857. 859 is the line `SAY 762 decision then m` (before 1, after 0) |
| `notice-base:notice::at-964d5afd` | 19 red: the same two, 820 (14), 783 beside, 767 (2) |
| `people-base:people::at-964d5afd` | 6 red: 857, 763 (3), 762 (2) |

## Faults, each proven loaded

| Fault | k3s-menu | My probe |
|---|---|---|
| everyClosedRefused | red (763) | |
| secondLine | red (762) | |
| bioSaidEmpty, swallowBio | red (445) | |
| newestByTime, emptyPairOpens, dropsAllKept, keepsFirstOnly | **green** (855) | red |
| b_neverForgotten, b_newForgets, b_swallowAccount, b_repeatMinute, b_closeNotInDecisions, b_refusedCodeIsUnsure | red | |

`seen-a`, `seen-b`: the four green ones together over the 23 other staff files that reach the menu or the look-up: 129 and 146 green.
