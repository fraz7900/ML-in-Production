T-041 S7 P5a1: the cards of the person who is asked

## What this brings for users
Nothing yet. No screen, no timer, no request. Nothing uses the new code, and `PRACTICE_SCREENS_ENABLED` is `false`.

## What changes
New `practice/answerMachine.ts`, a pure function `next(state, input) -> { state, effects }`, and `card(state)` for what to draw.
- A request is known only while it is open and addressed to me. The list is read at start, online and in the foreground. A list asked for before an event does not remove that event's request.
- The oldest is in front and stays there while it is known. `more` counts the others.
- "Not now": the card goes at once, the decline is sent, and the request is never a card again. A tap names its card.
- A final word stays, whatever says `pending` later.
- A block removes every card of that person at once, from this phone or by an event from another one. A list asked for before the block brings none back.
- No card and no tap while the phone rings or talks.

## Decided rules used here
- The call's screen counts as `talking` until it is closed (P6 reports it so).
- A card brought back on `free` starts its first second (no tap counts) anew. **For P9.** `card()` is `null` in between.

## Tests and faults
`__tests__/practiceAnswerCards.test.ts`. Each fault turned a test red: recipient not checked; final word not kept; start does not read; list wins always; front replaced by an older one; tap id not compared; decline not sent; dismissal forgotten; block keeps the cards; older list brings a blocked one; slot ignored.

## Results
- The new tests and `surface.test.ts` pass; typecheck and lint pass. All app tests run at the head of P5b.

## Limits
- **A card comes back after a call without a read**, so it can be a dead one until the next list or event. P5a2 reads it first.
- Nothing reads a request whose length is over (P5a2). "Not now" is sent once (P5a2 adds the three tries). No yes (P5b).
- "1 more request" counts cards that have not been read again, so it can be too high for a moment.

## What P6 must keep
- A `list` input carries the time the list was asked for.
- A block heard from another phone comes in as `blocked`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
