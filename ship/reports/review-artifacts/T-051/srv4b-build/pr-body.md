# srv4b: the small rest of the server slice srv4 (T-051)

Tests, comments, one scan note and one README sentence. No behaviour of the server changes. Start: `118a42a4`.

| Finding | What changed |
|---|---|
| 611 = 621 | The 571 cases count their 12 s from the start of the stalled step. The child keeps its 20 s. Outer limit 45 s. |
| 612 | New case: a kill error with a child that still lives (the test ends it). The 571 cases check that the stalled step was told to stop. |
| 622 | The read-only insert cases also hold a lower-case and a mixed-case insert. |
| 613 | The note is a condition: "if it is a note, put it in a // comment outside the SQL". Rules and lists unchanged. |
| 610 = 620 | One comment line in `app.ts`; one case: a plain close during the ping leaves no interval. |
| 601, 602 | Cases in `j5a-together.test.ts`, next to the other stop test of the two jobs. |
| 603 | `app.ts` pool comment names the small cleaning and the erase loop; README: replaced accounts' chats are erased by `ERASING=chats`. |
| 670 (pre-existing) | `staff/test-read-fixtures.ts` only: the handle is always one that `DisplayHandle` takes (second commit). |

## F-T-051-670

| Proof | Result |
|---|---|
| Old line, planted id ending in `-`: cases 714 and 740 | RED, both `expected 400 to be 201` |
| New line, same planted id | GREEN, both |
| 100,000 handles per counter 5 / 25 / 120, refused, old | 9.50 % / 13.94 % / 31.19 % |
| The same, new | 0 / 0 / 0 |
| All of `src/staff`, three shards, own databases | 43 files, 497 tests passed; typecheck and lint clean |

## Red before the repair (611, 613)

| Condition | Result |
|---|---|
| 611: child start 8 s slower, old test | RED: both 571 cases (`expected null to be an instance of Error`) |
| 611: child start 8 s slower, new test | GREEN: both 571 cases and the healthy case (8.8 s) |
| 613: new note case, old note | RED |

## Planted faults (one at a time, no module cache, each proven loaded, restored in `finally`)

| Fault | Case | Result |
|---|---|---|
| no `canWaitForChild = false` | 612 | RED |
| no `controller.abort()` | 571, both | RED |
| the two job closes one after the other | 601, both | RED |
| a failed close is not rethrown | 601, both | RED |
| `Promise.all` instead of `allSettled` | 601, both | RED |
| no `if (closing) return` before the intervals | 602 | RED (3 intervals started) |
| no `!closeRequested` guard alone | 602 | **GREEN**: redundant, `closing` returns first |
| neither guard | 602 | RED (both jobs started) |
| `clearInterval(noticeTimer)` removed | 610 | RED |
| the INSERT match case-sensitive | 590, three files | RED |

## Checks

`index-shutdown.test.ts` and `j5a-together.test.ts` 12/12, `lock-sites.test.ts` 70/70, typecheck, lint, `git diff --check`. The whole suite was not run.

176 changed lines (brief: about 150).

## F-T-051-640, 650 (third commit)

| Finding | Proof | Result |
|---|---|---|
| 650: 602 and 610 also wait on the start itself | planted start that throws before the ping, old code | RED: both time out at 15 s, the error appears nowhere, the J5a case after them fails too |
| | the same, new code | both fail in about 1 s with that error; the cases after them are green |
| 650: 601 closes the app in `finally` | planted throw after `ready()` | the case fails with that error; the others are green (the close itself is not observed) |
| 640: `Object.hasOwn(savedEnv, key)` | a case adds `constructor`, the next one looks, old line | RED: the variable is still there |
| | the same, new line | GREEN, 13/13 |

`j5a-together.test.ts` 5/5, `phone-test-gaps.test.ts` 13/13, typecheck (also `scripts/tsconfig.json`), lint, `git diff --check`.
