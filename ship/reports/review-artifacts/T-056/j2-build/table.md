# T-056 J2: finding, repair, fault, message

Commits on `agent/T-056-j2-give-take`: merge `2c5b8e045a91d97537a86edc3a214f47d9495443`, tests
`ee002b62bf82041b6b99931b447c77bd6409f099`, repair `5a202b0824e603265054e8d1353e1a7cdbbca4d6`.
Faults: `faults.config.mjs` (`FAULT=<name>`; `OLD=1` puts in the tests of the merge commit).

| Finding | Repair | Fault | Old | New, with the message |
|---|---|---|---|---|
| 471 | the check compares pairs of source and imported module | `storeInApp` | green 12/12 | red: `[ 'app.ts files/give.js', …(4) ]` is not `[ …(3) ]` |
| 640 | `say` exported from `store.ts` and used in `receive.ts` | `bareWarn` (repair taken back) | green | red: `'500 internal'` to be `'503 files_full'` |
| 641 | one file sent in and given out | `otherKindName` | green 62/62 | red, only it: `[404, …]` to equal `[200, 'image/jpeg']` |
| 641 | same | `cutByOneSized` (stored bytes and size cut by one) | green 62/62 | red, only it: the bytes differ by the first one |
| 641 | same | `cutByOne` (bytes only) | 18 red | 19 red: the database refuses the row, so the old tests see it already |

The receiver's test for 640 mocks `../logging.js` (`vi.mock`, passing through unless the test says otherwise),
because the server's own logger catches every failure of its output: in the running server `warnNotice` does not throw.

Top head: shared build and typecheck, lint, and one run of `src/files`, `files-off`, `files-switch`, `src/logging`,
`src/app`, `auth/suspended`, `auth/small-clean`: 19 files, 444 tests, all pass (`top1.log`).
Merge commit: typecheck, lint, `src/files`, `files-off`, `files-switch`: 12 files, 283 tests (`merge1.log`).
`red1.log`: the new tests before the repair, 1 red (640), 75 green.
