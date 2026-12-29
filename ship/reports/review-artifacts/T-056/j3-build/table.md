# T-056 J3, head aae1364063278f1a36887f09bdbc394c5b1e142c (base 5a202b0824e603265054e8d1353e1a7cdbbca4d6)

Faults are planted in memory by `faults.config.mjs` (FAULT=name, OLD=1 gives the base's test files). It is run from
`data/<folder>/` of a worktree, because it finds the backend by a relative path.

| Point | Planted fault | Old test | New test |
|---|---|---|---|
| 660 | `f660_earlyCut`: cut 35 ms after the refusal, no look after the sign-in | green | red: the socket is closed before the release (`[false, true]` for `[true, false]`) |
| 661 | `f661_slowResume`: the sign-in ends 420 ms late, no look after it | green | red: one question was asked after the release (`[1, 0]`) |
| 662 | `f662_splitLateKey`: each waiter asks its own sum anew, the second key answer is 1.4 s late | green | red: 3 sums for 2 |
| 671 | `f671_uploadsInTheHour` | green (64/64) | red: the `uploads` key lives longer than 60 s |
| 671 | `f671_uploadCountsAsQuestion` | green (64/64) | red: a `fileQuestions` key exists |
| 671 | `f671_receiverWithoutAKind` (`files-switch.test.ts`) | green (39/39) | red: `fileRoutes` was called |
| 680 | `f680_readIsTrue`: everyone may read | red, misleading: a JSON parse error that prints bytes of the file | red: `expected 200 to be 404` |
| 651 | `f651_breakWhileHeld`: three tests break while they hold connections or a gate | not run (the reviewer's run stands) | the 4 broken cases fail at once, 61 pass, no hook time-out |
| 623, 650, 663 | `slow900`, `slow1500`: the sign-in is that much slower, no fault | the reviewers' runs stand | `receive.test.ts` 65/65 at both |

A hold that is not reached now fails at once: see `slow1500-second.log`, "refused or closed before the hold" after 1.5 s.

## Logs of the way there
- `slow1500-first.log`: the first edit, 5 red for timing reasons in the tests (not only the ones the findings name).
- `slow1500-second.log`: 1 red, my own hold for the sign-in case was on `preAuth.query`, which the look-up does not use.
- `slow1500-third.log`: green.

## Checks
`src/files`, `files-off`, `files-switch`, `read-limits`: 13 files, 294/294 (`final-listed.log`). Typecheck and lint exit 0.
149 lines added, 63 removed. The full run was not run.
