# Replay, Opus O, F5h

Subject `d8b6aead..c137fb0e`. Run from the worktree root at `c137fb0e`, with this folder at `data/f5h-o`. The shared package's existing `dist` was used, not built again.
Copied with `cp`: `f5g-o/` as this folder and `f5g-s/` as `f5g-s/` in it. No assertion and no path in a copied test was changed. S's tests run under my `jest.config.js`, not S's own.
Changed helpers: `faulty.js` knows `based8b`; `faults.js` has five new keys starting with `h_`. New: `n`, `u` and `p` (`.test.ts`), `based8b/` (the three product files of `d8b6aead`).
Cache off in every run; no tracked file is changed. `marks.txt` proves each fault was put in and ran.
Logs of this round: `log-*-f5h`, `log-n-*`, `log-u-*`, `log-p-head`, `log-own-d8b`, `log-wide-*`, `sweep-f5h-*`. Every other log came with the copies.

| What | Command | Result |
|---|---|---|
| 802, 807, 797 and other orders | `node data/f5h-o/run.mjs g-f5h "data/f5h-o/g\.test"` | 94 pass, 4 fail (known: Android, words, Block question open) |
| S's orders, 795 and 796 | `node data/f5h-o/run.mjs s-f5h "data/f5h-o/f5g-s/(orders\|e\|a)\.test"` | 80 pass |
| 795, mine | `node data/f5h-o/run.mjs e-f5h "data/f5h-o/e\.test"` | 12 pass |
| Form on a call's screen | `node data/f5h-o/run.mjs h-f5h "data/f5h-o/h\.test"` | 12 pass |
| New orders around a suspension, next account | `node data/f5h-o/run.mjs n-head "data/f5h-o/n\.test"` | 98 pass, 8 fail (all F-T-048-817) |
| The same on the old files | `FAULT=based8b node data/f5h-o/run.mjs n-d8b "data/f5h-o/n\.test"` | 34 pass, 72 fail, the same 8 among them |
| Outbox alone: nested, throwing, closed | `node data/f5h-o/run.mjs u-head "data/f5h-o/u\.test"` | 52 pass |
| Practice card over a profile form | `node data/f5h-o/run.mjs p-head "data/f5h-o/p\.test"` | 24 pass |
| New tests on the old files | `APPSIDE=1 FAULT=based8b node data/f5h-o/run.mjs own-d8b "__tests__/f5hApp\.test"` | 24 fail, 28 pass |

`u.test.ts` on the old files fails 38 of 52. That is no measure of the old nesting: there the app's listener queued, and the outbox alone has none.

## Faults

`node data/f5h-o/sweep.mjs f5h own "__tests__/(f5[bcdefgh]?App\|t033-s3f-two-lines\|t033-s3e-(answer-limit\|opus-r1\|safety-notice))\.test" <0..2> 3 <the five keys>`: 336 tests.

| Fault | Result |
|---|---|
| `h_holdForgets`: a suspension drops the waiting thanks | killed, 14 |
| `h_closeKeeps`: closing keeps the waiting thanks | killed, 9 |
| `h_secondNotKept`: a second thanks is dropped while one waits | killed, 5 |
| `h_claimNotRestored`: the enclosing claim is not given back | survives, F-T-048-819 |
| `h_blockThanked`: an unseen Block is thanked as a report | survives, F-T-048-818 |

The two survivors also pass the 84 other suites that name the outbox, the app root or a safety screen (`wide.txt` lists all 96 with the near ones; three shards each, `log-wide-*`).

By reading only: no product listener calls `sent()`. Not run: a device, real speech, a live service, the whole suite, typecheck, lint.
