# Replay, Opus O, F5g

Subject `637021c2..d8b6aead`. Run from the worktree root at `d8b6aead`. The shared package's existing `dist` was used, not built again.
Copied from `f5f-o/`, assertions unchanged. My changes to its helpers: `base637` in `faulty.js`, five keys starting with `g_` in `faults.js`.
New: `g.test.ts`, `h.test.ts`, `base637/` (the three product files of the start commit). Cache off in every run; no tracked file is changed.
Written in this round: `log-e-head`, `log-g-head`, `log-g-637`, `log-h-head`, `log-near-f5g`, `log-own-637`, `log-saved`, `log-rnd6` and `sweep-f5g-0` (all `.txt`), and new lines at the end of `marks.txt`. Every other `log-*`, `out-*` and `sweep-*` file is from F5f.

| What | Command | Result |
|---|---|---|
| 795 | `node data/f5g-o/run.mjs e-head "data/f5g-o/e\.test"` | 12 pass |
| Never none, rest of a success | `node data/f5g-o/run.mjs g-head "data/f5g-o/g\.test"` | 78 pass, 20 fail, see below |
| The same at the start commit | `FAULT=base637 node data/f5g-o/run.mjs g-637 "data/f5g-o/g\.test"` | 36 pass, 62 fail (mostly said twice) |
| Form on a call's screen | `node data/f5g-o/run.mjs h-head "data/f5g-o/h\.test"` | 12 pass |
| 780, 760, 750, 751, 790 | `node data/f5g-o/run.mjs saved "data/f5g-o/saved/(orders\|receipt\|dual\|q4\|q5\|wait)\.test"` | 42 pass, 2 fail (known 761) |
| Random orders | `KNOWN795=0 SEEDS=60 PART=6 node data/f5g-o/run.mjs rnd6 "data/f5g-o/c\.test"` | 60 pass |
| New tests and test 701 on the start version | `APPSIDE=1 FAULT=base637 node data/f5g-o/run.mjs own-637 "__tests__/(f5gApp\|t033-s3f-two-lines)\.test"` | 31 fail, all in `f5gApp`; 701 passes |

The 20 failures in `g.test.ts` at the head:

- 8, "barred, 204, lifted, 500": F-T-048-807. At the start commit these 8 pass.
- 8, "barred, 204, 500, lifted": the known 797, the same at the start commit.
- 4, Android with words, Block question open: known, the same at the start commit.

## Faults

`node data/f5g-o/sweep.mjs f5g own "__tests__/(f5[bcdefg]?App|t033-s3f-two-lines|t033-s3e-(answer-limit|opus-r1|safety-notice))\.test" 0 1 <keys>`: 284 tests in 11 suites, each fault put in once and run in 10 suites.

| Fault | Result |
|---|---|
| `g_wordlessClaimsUnderCover`: the form claims a wordless report under a cover | killed, 9 |
| `g_inheritedUnseen`: an inherited success is passed on as unseen | killed, 2 |
| `g_inheritedBlockQuiet`: an inherited Block says nothing | killed, 1 |
| `g_inheritedSkipsRest`: an inherited success leaves form and words as they are | killed, 1 |
| `g_pendingNeverCleared`: the mark of the report on its way is never taken away | survives; no finding |
| `spokenOnlyFree` (796) | killed, 1 |

`g_pendingNeverCleared`, by reading: after a failure the form's failed line takes the late answer first, and a new attempt replaces the mark. Only two real 204s in reverse order differ, one thanks instead of two, and neither count is wrong for two accepted reports.
