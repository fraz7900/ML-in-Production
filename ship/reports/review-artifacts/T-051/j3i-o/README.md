# T-051 J3i, second review (Opus), head e13b55f1

Run from this detached worktree. No tracked file is edited; every fault is put in while the file is loaded, with a mark in `logs/NAME.loaded`.

- `node data/j3i-o/locks.mjs`: the scan at 27c2e354, e25fc882, 7fae2485 and e13b55f1 side by side (four digits per case, in that order). Part A is forbidden SQL (1 is right), part B allowed SQL (0 is right). Result in `logs/locks.log`.
- `node data/j3i-o/cost.mjs`: time of one whole scan, J3h against head.
- From `projects/yaarian/services/backend`: `node ../../../../data/j3i-o/run.mjs [name...]` runs the faults one at a time; times in `timing.txt`. `hangSetup` takes 90 s, `midNoEnd` and `p542_none` 40 s each.
- From the same folder: `node ../../../../data/j3i-o/warn.mjs NAME head|base FILE...` runs test files with traced warnings.
- `db.mts`: what is left in `yaarian_j3io_test`; with `drop` it drops that one database.

The folders `tmp/yaarian-j3h-*`: three come from faults that forbid the removal itself, `JROD8o` from `hangSetup` (F-T-051-571).
