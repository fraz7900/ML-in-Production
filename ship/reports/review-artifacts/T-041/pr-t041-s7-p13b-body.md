fix(mobile): the last points of the asked side, the screens and the switch (T-041 S7 P13b)

## What this brings for users

The practice screens stay switched off. When they are on:

- When the card says why it needs the microphone, the answers move down. "Report or block" now does nothing for that second, like the answers, so a quick second tap on "Yes" cannot open it.
- If that sentence lands outside the visible part of the card, the card scrolls to it.
- A card that comes back because I asked the same person is announced to a screen reader, no longer says that I am in another call, and does not come back if the request has ended.
- Closing the report panel does not announce the card a second time.
- The switch "practice requests": after a server error the app asks what is stored before it moves the switch back; a failure text goes once it turns out the change was saved; the position is read again when the app comes to the front and when Settings is opened.

## Changes

- `viewmodel/practiceCard.ts`: "Report or block" is held when something above it has moved on the card that is up; what was said is kept for the session, and forgotten for a card I put away.
- `ui/useShownSentence.ts` (new): scrolls the sentence into sight, no further than its start, and not at all if it is in sight.
- `practice/answerMachine.ts`: requests the server has given a final word on are remembered apart from "Not now".
- `practice/ownState.ts`: a 5xx is followed by a read; a new `refresh` reads one at a time.
- `practice/meeting.ts`, `screens/NotYet.tsx`: `refresh` at the front and when Settings is opened.
- `ui/PracticePart.tsx`: the failure text goes when the switch shows the wanted position.

## Tests

- The first commit holds the failing cases.
- Two existing tests changed:
  - `practiceRequestsSwitch`: a 500 was expected to move the switch back without a read. That behaviour is what changes; the 500 now has its own case with the read, and 429 keeps the old one.
  - `practiceAsk`: a stand-in for my own state got the new `refresh` method.

## Faults put in on purpose

19, one at a time, against the practice tests. Each turns a test red.

## Results

Typecheck and lint clean. Full app suite (run with P13c on top): 3125 passed, 10 to do, none failed; Jest warned once that a worker did not exit cleanly, and `--detectOpenHandles` over the touched test files reports nothing. `scripts/check.sh` passes.

## Limits

- Not tried on a phone or an emulator. The scrolling rests on the layout measures React Native reports; tests give them by hand.
- "One read at a time" holds for the reads at the front and in Settings. The reads at a socket open and after a refusal are as before.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
