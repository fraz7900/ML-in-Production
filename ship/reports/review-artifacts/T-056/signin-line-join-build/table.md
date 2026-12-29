| Run | Result | Log |
|---|---|---|
| The test 20 times, beside `files/store.test.ts` and `auth/sign-in-line.test.ts` | green (20 `RUN300` lines, 140 tests passed) | `twenty-beside-counted.log` |
| Fault `noline`: uploads sign in without the line | red: no upload got the line's 503 | `fault-noline.log` |
| Fault `foreground`: uploads sign in through the foreground pool | red: connections taken, 88 against 1 | `fault-foreground.log` |
| Fault `refuses`: the places of a key counted over all keys | red: 205 full-line words for 204 refused uploads, the extra one is the chat request | `fault-refuses.log` |
| Shared build, typecheck | pass | `build-shared.log`, `typecheck.log` |
| Lint, `apps/mobile/data/**` ignored (old scratch of this worktree) | pass | `lint-without-scratch.log` |
| `src/files src/auth src/admission.test.ts` | 30 files, 676 tests passed | `tests.log` |

`twenty-beside.log` is the same run without the count: the default reporter hides a passing test's output.
Faults are made by `vitest.fault.config.mjs` while the source is loaded.

Other sentences about uploads or sign-in (README, comments): none found that the join makes untrue.
