# Replay of the F7d delta review (T-052, O), head d745d88b

From the root of the worktree. Database `yaarian_f7do_test` (made when missing, dropped by `clean`). One run at a time: the faults change a real source file and put it back in a `finally`.

- 870, the moved text: `node data/f7d-o/compare.mjs`. Guards: `bash data/f7d-o/check.sh test src/safety/erase/ended.test src/safety/erase/f6b-hold`
- 871: `node data/f7d-o/faults.mjs l i` (one column each; both red)
- 872: `node data/f7d-o/faults.mjs o2 r4` (the round ends at the failing chat, oldest first and newest first; both red)
- Own faults: `node data/f7d-o/faults.mjs n1` (red) and `n2` (green: F-T-052-873); `--older n2` (green); `--probe n2` (red)
- 873 on the product as it is: `bash data/f7d-o/check.sh probe` (green)
- `check.sh build` first, then `typecheck`, `lint`, `clean`

Results: `faults-result.txt`; proof that each changed module ran: `marks.txt`. Green runs: `green-story.log`, `green-clock-guards.log`, `erase-1.log` to `erase-3.log` (together all 18 files, 93 tests), `lock-sites.log`.
`typecheck` leaves out the build of the shared package, because tests ran beside it; `build` had run at this head just before.
