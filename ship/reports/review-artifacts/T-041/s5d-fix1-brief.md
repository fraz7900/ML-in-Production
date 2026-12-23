# T-041 S5d, correction 1 (F-T-041-1001 to 1003)

From `9b207f7f`, in your folder, branch `agent/T-041-s5d-name`. The review: `data/reviews/t041-s5d-opus-r1.json` in the main checkout `/home/fraz79/projects/paseo-trial-repo`; the reviewer's test, its jest configuration and the breakages in `ship/reports/review-artifacts/T-041/s5d-opus-r1/`. Your function and its use in `CallLayer.tsx` are right and stay as they are.

1. **1001 (MAJOR, `[missing context]`: my brief named only `CallLayer`).** `SignedInApp.tsx` draws the call layer at two different places (chat open, tabs), so React builds it anew when a chat opens or closes during a call, and the kept name is lost.
   - Repair: a fixed `key` on the one `<CallLayer>` element, as the reviewer tried, with one line of comment that says why it must not go away.
   - Test first: take the reviewer's cases A, A2, B and B2 and their controls over. They use the real `SignedInApp`. The package `test-renderer` is not declared by the app, so a committed test must not import it: use the helpers of the existing tests that already mount `SignedInApp` (`test-support/`). If the existing helpers cannot show that a component was built anew, stop and tell me before you write a new one.
2. **1002 (MAJOR).** Test 12 must run where the app really reloads the friend list: `SignedInApp.tsx`, `onEvent`. `call.ended`, `call.declined` and `call.cancelled` cause no request for the friend list or a profile there. Both of the reviewer's breakages must turn it red: the three events added to the condition in `onEvent`, and a `useEffect` in `CallLayer` that reloads when the call has ended. Keep the present test 12 only if it still adds something.
3. **1003.** The PR text: say how the name survives when a chat opens or closes; say where test 12 runs; name the limit (when the phone has ended the app nothing is kept; the call screen then does not come back at all).

**Only these three points.** For your information, not for this slice: on Android a screen reader can reach the controls under the call screen; that goes to the slice that builds the screens.

**Checks:** as in `s5d-brief.md`: the new tests red before the repair and green after; each breakage red once, then undone; the whole mobile suite, typecheck and lint side by side (at most 4 workers altogether); `bash scripts/check.sh`. No existing test changes. Commands as before (D-331). Commit the tests first, then the repair; push once, when everything is green; no pull request.

Finish with a short message: head, changed lines, which test was red with which breakage, results.
