# Keep late safety retries from restoring state after sign-out

F-T-048-846 guards `SafetyOutbox.sendAgain` after the retry settles. Report and block tests cover a 500, a 400, no answer, a 204 after sign-out, and a 204 after the retry times out. The baseline restored `written` and `refused` for both kinds on failure or timeout. A 204 before the timeout already passed in both cases. With the guard, all ten cases pass.

F-T-048-847 covers clearing the sending message’s draft while another form shows inherited words and preserving newer unsent words after a receipt. F-T-054-237 covers the refused friend-request notice after a friendship appears and ends.

| In-memory fault | Regression case | Result with fault loaded |
| --- | --- | --- |
| `p1_guardAlsoScoped` | N3 | Failed because the sending message’s draft still held the submitted words. |
| `p1_clearWhateverIsInherited` | N6 | Failed because the sending form could no longer inherit the newer unsent words. |
| `p2_refusedBecomesFriendship` | P2 | Failed because the refused-send notice disappeared after the friendship ended. |

All three runs used `--no-cache` and recorded markers confirming the fault was applied and the transformed module executed.

The full mobile suite passed with two workers outside the sandbox, with 292 suites passed, 4,253 tests passed and 10 TODOs. Jest warned that one worker was force-exited during teardown. The sandboxed attempt had five failing suites, including subprocess and IPC permission errors. Workspace typecheck, lint and `git diff --check` passed. Backend runtime tests, database and container checks, and the repo-wide gate were outside this run.
