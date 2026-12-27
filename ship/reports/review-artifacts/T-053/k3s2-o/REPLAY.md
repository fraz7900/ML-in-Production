# Replay of the Opus delta review (O) of K3s2, fd3493495c6481e33e7a0bd126aed035b207a4c0

From the root of the worktree, with this folder at `data/k3s2-o/`:

`TSX_DISABLE_CACHE=1 node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3s2-o/runner.mjs <job> ...`

A job is `<label>:<probe>:<-t filter>:<fault, faults with +, or at-commit>:<staff test files>`. `QUIET=1` leaves out the SAY lines.
The runner creates `yaarian_k3s2o_test` on 127.0.0.1, runs at most two jobs side by side and drops it by its full name. File cache
off; faults and older revisions are planted while the module loads and leave a mark in `marks.txt`. No tracked file is changed.

`runner.mjs`, `kit.ts`, `vitest.config.mjs`, `notice` and `people` are those of `k3s-o/`, `verify` is that of `k3s-s/`; only the
database name differs. `delta.probe.test.ts` and `faults.mjs` are new.

| Job | Result |
|---|---|
| `clean::::k3s-menu` | 31 green |
| `notice:notice`, `people:people`, `verify:verify` | 30, 13, 24 green |
| `delta2:delta` | 35 green (`delta.log`: the same with 6 instead of 24 walks, 17 green) |
| `tests-before:::at-9d901670:k3s-menu` | 10 red: 850 (3), 856, 851, 852, 857, 858, 859 (2) |
| `verify-before:verify::at-9d901670` | 6 red: 850 (3), 856, 851, 852 |
| `notice-before:notice::at-9d901670` | 2 red: 856, 858 |
| `people-before:people::at-9d901670` | 1 red: 857 |
| `delta-before:delta::at-9d901670`, `delta-base:delta::at-964d5afd` | red (see the logs); the "observed only" lines are the same as at the head for 866 and 867 |

## Faults, each proven loaded

| Fault | k3s-menu | The six older files that press m (113 green when clean) | `delta` |
|---|---|---|---|
| refusalDropsDecision (mine) | red (859) | | red |
| secondReadLogs (mine) | red (762, 851, 852, 855) | | red |
| carriesDecision (mine) | **green** | **green** | red |
| firstDecisionOnly (mine) | **green** | **green** | red |
| nothingForgotten (mine) | **green** | **green** | red |
| newestByTime, emptyPairOpens, dropsAllKept, keepsFirstOnly (855) | red, one each | | |
| swallowBio (T-055 445) | red (445) | | |

The older files: k3d2-points, k3e-repro, k3h-repro, k3k-repro, k3m-rule, k3n-repro.
