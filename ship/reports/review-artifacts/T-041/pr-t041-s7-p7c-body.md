# T-041 S7 P7c: fix pass 1 for the practice screens (still behind the switch)

Branch `agent/T-041-s7-p7c-fixes`, from `6edba0a5` (P10b), head `494108ec`. The first commit holds the review's cases as failing tests.

## What this brings for users
- A screen reader on Android is now told of a request's card, "Connecting to …", the texts after a yes and the waiting screen, also a second request with the same words (F-T-041-2534).
- Under a call's screen nothing of the practice side is spoken. A text that came meanwhile is said when it can be seen; a card already said is not said again (2535).
- A tap on "Ask" that cannot be carried out says "Something went wrong. Please try again." on the profile; the choices stay (2548).
- The two groups of choices are named "Language" and "Sentence" for a screen reader; the second appears once a language is chosen (2550).

## Changes
- New `ui/usePracticeSpoken.ts`, used by the card and the waiting screen. It announces on both platforms. Why not a live region: the card and its texts are drawn anew, so a region would come with its words and may stay silent, and the same words for the next request would be no change.
- So the waiting screen has no live region any more: never twice. One P7b test asserted that region; it now asserts the announcement on Android instead.
- The call's screen (friends and practice) is unchanged: `useSpoken` on iOS, its standing live region on Android.
- `ui/PracticePart.tsx`: group names, the failure sentence, silent under a call.

## Tests and faults
- New `t041-s7-p7c.test.ts`: the findings, what 2536 names first (card speech, the back button after a change of screen, a friend's "Connecting…"; "Report or block" is held by P10b's tests, the scrolling part by the P7b test), the two of 2549, the update notice inside `Underneath` (2527).
- Deliberate faults, one at a time, each turns a test red.

## Results
- App: 205 suites, 2986 passed, 10 todo.
- `tsc`, `eslint`, `scripts/check.sh`: pass.

## Limits
- Size: 399 changed lines (311 of them the new test).
- Nothing was tried with TalkBack. As far as I know Android 16 marks this kind of announcement as deprecated; I did not check what a phone does with it.
- Android: "Connecting…" on the waiting screen is followed by the call's screen with the same word in its live region. I expect a region that has just been drawn to stay silent; not tried.
- A failed tap under a call is not said later; its sentence stays on the profile.
- A choice is 48 high on the practice part only; the older chips and rows are unchanged (2526).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
