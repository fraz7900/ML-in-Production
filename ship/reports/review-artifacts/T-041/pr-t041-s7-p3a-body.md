T-041 S7 P3a: the asker's machine, sending

## What this brings for users
Nothing yet. A pure function, `next(state, input) -> { state, effects }`, that no screen or runtime uses. The switch `PRACTICE_SCREENS_ENABLED` is off.

## What changes
New `practice/askMachine.ts` with rules 1 to 4 of the plan (2.1):
- one key for one tap, old after 60 s by timer, by clock, or when the clock went backwards;
- 503: one repeat after 2 s, then "not sent"; "Try again" repeats once, and with an old key reads the list first;
- no network: repeats after 2, 4, 8, 8 s and at `online`, at most 6 creates a minute in all;
- the list, when the app is unsure: a request is this phone's only if requester, person, language and sentence match, the run had not met its id before the tap, and it is the only one that fits. After an unreadable reply an empty list is the usual ending, never "not sent".

## Limits
- "Cancel" while sending or waiting does nothing until P3c. "Close" at an ending works.
- A 409 `conflict` only shows a refusal; rule 11 is P3c.
- Waiting does not read yet and a yes is not joined: P3b.
- Two phones of one person that ask the same person in the same language with the same sentence, where this phone's reply is lost, cannot be told apart.

## Tests
`__tests__/askMachine.test.ts`, with shared helpers in `test-support/askHarness.ts`. Deliberate faults, each turned a test red: new key at a repeat; key not aged by the timer, by the clock, by a clock gone backwards; no repeat limit at 503; "Try again" posts with an old key; other pauses; no limit a minute; `online` does nothing; requester, language, sentence not compared; a known id taken; first of two taken; unreadable says "not sent"; list failure not repeated; a first send held back by the limit never goes out.

## Results
Typecheck, lint and `scripts/check.sh` pass; the slice's tests and `surface.test.ts` pass. The full app run is made once, on P3c's head.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
