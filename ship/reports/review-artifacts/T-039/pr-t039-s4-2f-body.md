## T-039 S4.2f: the phone test screen's open points before the measured test (D-446)

Base `81efe59c`. Two branches, one stacked on the other:
- `agent/T-039-s4-2f-open-points`: the code, only under `apps/mobile/dev/`.
- `agent/T-039-s4-2f-b-tests`: the tests (split off because of size).

Nothing under `src/`, `packages/shared/**` or the server changes, no package is added, the line format is unchanged.

### The rule
The test screen watches the call and never stands in its way. What the session's calls need to remember is kept under the session's call runtime (`dev/callMemory.ts`), not on a screen.

### Points and the test that shows each (`__tests__/t039-s4-2f-screen.test.ts` unless named)
| Finding | What changes | Test |
|---|---|---|
| 1381 | No error of a line, a reading or a listener reaches End, Block or Accept | "with a line writer that throws" |
| 1382 | A Block that rejects counts as failed and its count is given back | "a Block that throws inside" |
| 1383, 1364 | "Blocking…"; then "We don't know whether the block arrived…" until an answer that began after the failure; "Ready…" with "The block did not arrive."; the good end only on the server's word | the two "F-T-039-1383" tests; "words and the button never contradict" |
| 1141, 1387 | A Block on its way or confirmed survives a new screen; a late success and `block.applied` count; a gone screen starts no read | "a Block on its way survives a new screen" |
| 1144, 1241, 1261 | A new screen keeps the call's number, clock, "I hear" and readings; the old read is cancelled | "a screen built anew during a call" |
| 1366 | A screen taken away while the app is in the background ends the call at once, without a timer | "a screen taken away in the background" |
| 1365, 1388 | Two mounted screens, six calls and a Block, both phones' lines, "event first" and "room closed first" | "every line of both phones" |

For 1366: React Native sends `background` when the activity pauses (`AppStateModule.onHostPause`) and unmounts the React screen on destroy (`ReactDelegate.onHostDestroy`). Read in the source, not tried on a phone.

### Checks (at the head of the test branch)
Typecheck, lint, the scripts typecheck and `bash scripts/check.sh` pass; the full mobile suite passes (167 suites, 2264 tests, 10 todo).

Breakages, one line at a time: 29 tried, 28 noticed, among them the eleven of the Opus review. Not noticed: the safety box being listened to once for each panel instead of once for the session (no visible difference).

Astra's round-3 probes, run on the new code: 31 of 38 pass unchanged. Of the 7 others, one expects the old fault (a Block rejected because a line could not be written), one attaches its late-success signal after the safety box exists (passes when the expected count of that signal is 1 instead of 2), and five are the app's own call screen (1363, 1384, 1385; in the guide for the person).

### Not tested
Anything on a real phone; a real backend or LiveKit; the order of "call ended" and "room closed" in reality.

### Open
- After a Block that was confirmed only late, no `blocked` line is written (as before).
- When the screen is taken away, the `ended` line and the last reading are written only if a screen is built again.
- `HarnessCall`, `CallControls` and `CallNotices` take an optional `report`, used only by tests.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
