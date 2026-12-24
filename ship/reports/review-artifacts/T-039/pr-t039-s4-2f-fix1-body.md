# T-039 S4.2f fix 1: the report belongs to the session, and a Block is "not known" until it is settled

Base `fc847300` (stacked on the two S4.2f branches). Only `apps/mobile/dev/` and tests. Nothing in `src/`, `packages/shared/**` or the server. The line format is unchanged.

## The report
- One reporter per session (`scope.owned("harness-report", …)`), made after the call runtime and stopped only by the session scope. A screen shows and passes on taps.
- One set of native parts per session, so a rebuilt `HarnessPairing` reads the room and microphone the runtime really uses. A pairing that succeeded is kept too.
- After the session closes, nothing late is written or read. An old panel's buttons do nothing.
- `blocked` is written once, with the number of the call in which Block was tapped, also when it is confirmed late.

## Words after a Block
| State of the request | Words | Call | Red box |
|---|---|---|---|
| under way | Blocking… | no | none |
| no answer, lost, or server fault | We don't know whether the block arrived. If a red box offers Try again, tap it. If there is none, restart the command on the computer. | no | may be there |
| the same, server not answering for 10 s | Check the cable and that the command is still running on the computer, and wait. We don't know yet whether the block arrived. | no | may be there |
| refused by the server (4xx) | Ready… / The block did not arrive. | yes | Block entry removed |
| arrived | These two phones may not call each other any more… | no | Block entry removed |

A consent read never changes what is known of a Block.

## Assertions of the last pass that changed, because they held the old rule
- `t039-s4-2a-wiring`: `watch` gets the safety box as a fourth argument.
- 1382: what throws inside is "not known", not "did not arrive".
- 1383/1364: "did not arrive" now needs a refusal (429), not a lost line.
- 1383/1548: a lost reply stays "not known" until "Try again", although consent says not_found.
- 1141/1241: the report keeps its hold on the controller while no screen is there; it gives it back when the session closes. The reading comes on the call's own 5 s (15, not 17).
- 1366: the end's lines come at the moment of the end, not at the next screen.

## Guide rows (F-T-039-1523)
1. At Block: "Check that both phones have gone quiet. If the other phone still shows the clock or 'Waiting…', tap End call there at once, then Close."
2. Step 16, "Blocking…": "Wait. It can take up to 30 seconds."
3. "We don't know whether the block arrived…": "First, if the other phone still shows a call, tap End call there, then Close. If a red box shows Try again, tap it. This attempt does not count. If there is no red box and the sentence stays, stop the command and start it again."
4. "Check the cable … We don't know yet whether the block arrived.": "Check both cables and that the command is still running, then wait 15 seconds."
5. "Ready…" with "The block did not arrive.": "On the other phone tap End call, then Close. This attempt does not count. When both show Ready, tap Call again here, Accept on the other, and Block when both clocks run."
6. The five-minute call, from 4:00: "The phone asks 'Still hearing the other side? Tap once more.' On each phone tap 'I hear the other side' again. Without this second tap the long call does not count."

## Checks, head 1a3f275c
After d6efe22c only the 1541 test changed (it now runs the screen's own native factory): typecheck, lint and the `t039-s4` suites were run again; the full suite, the scripts typecheck and `check.sh` were not.

At d6efe22c:
- Typecheck, lint, scripts typecheck: clean. `bash scripts/check.sh`: exit 0 (83 passed, 1 skipped).
- Full mobile suite: 2275 passed, 10 todo, 167 suites. In two of the three full runs on the final code, `phoneCallTest.test.ts` (`scripts/`, untouched) failed; it passes alone (4 of 4). Likely its 30 s limit under load; not shown.
- 22 deliberate breakages in `dev/`, each with its own Jest cache: all noticed (one needed one more assertion).

## Open
- A lost reply, no `block.applied`, and the ended call already closed (so no red box): the phone stays at "We don't know…" until the command is restarted. A consent read settled this before.
- The controller only says "failed", so the panel reads the request's own error by wrapping `api.block` for the turn in which the request starts.
- Not tried on a phone or with a real renderer.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
