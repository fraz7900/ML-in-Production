# T-041 S7 P10a: the microphone is asked for before a request or a yes goes out

Branch `agent/T-041-s7-p10a-microphone-first`, from `afc2f279` (P8), head `cf308ab5`. The practice screens stay switched off.

## What this brings for users
- The first "Ask" and the first "Yes" bring the phone's microphone question before anything is sent. Without this, the question would come after the join, and the other person would have said yes in vain.
- Without the microphone nothing is sent. On a profile the choices stay; on the card the request stays. Both say: "To talk, Yaarian needs your microphone. You can allow it in your phone's settings."

## Changes
- `practice/microphone.ts`: one question for both sides. One native question at a time; never from the background; a failed question is no; no answer within 60 s (the life of a request) is no.
- The session and the card's door have `microphone`; `callRuntime` has `requestMicrophone`, which is the capture bridge's own question.
- Card: a permission given late sends no yes if the card has gone, changed, or had its answers moved since the tap. The new sentence moves the answers, so their 1 s guard starts again, and it is said again at every further tap.
- Asking: the empty `beforeAsk` place left by P8 is gone; the door brings the question.
- Friends' calls ask where they asked before.

## While capture is switched off: what that means for a trial
`NATIVE_CAPTURE_ENABLED` is `false`, and the call scope uses the unavailable native stack, so every platform answers "denied" today. With the practice screens switched on, every Ask and every Yes would be refused with the sentence above, and its advice about the phone's settings would not help. A trial needs capture switched on and wired first; there is no path for iOS. No switch was changed here.

## For the branches that meet this one
`PracticeDoor` and `AnswerDoor` now need `microphone`: stand-in doors in other branches' tests need it when they are merged. The profile's sentence is announced with `AccessibilityInfo` directly.

## Tests and faults
- New: `practiceMicrophone.test.ts`; the card's microphone tests; the session's wiring; `requestMicrophone` of the call runtime; the profile part without the microphone.
- 35 deliberate faults, one at a time, each turns a test red.

## Results
- App: 198 suites, 2893 passed, 10 todo.
- `tsc`, `eslint`, `scripts/check.sh`: pass.

## Limits
- Size: 428 changed lines (170 in source, the rest tests); I had estimated 330.
- The phone's own question was not tried on a device; the tests use a stand-in.
- Report and block from the card (P10b) are not in this slice.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
