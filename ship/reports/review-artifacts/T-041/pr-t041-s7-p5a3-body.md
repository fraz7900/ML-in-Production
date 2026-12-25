# T-041 S7 P5a3: no dead card behind a text

Branch `agent/T-041-s7-p5a3-no-dead-card`, on top of P10a (`cf308ab5`), head `1cb09e69`. First commit `e0668074`: the three cases, failing. The practice screens stay switched off.

## What this brings for users
- A request whose time ran out while it waited behind a text or behind "Connecting" is no longer drawn with Yes and Not now. The app asks the server first.
- The same when the app comes back to the front: a card whose time is over by the app's own counting is not drawn until the server has answered.

## Changes (`practice/answerMachine.ts`)
- F-T-041-2501: the length is checked each time a card comes into sight, not only when a request becomes the front one. Two exceptions stay: a card that a list has just brought back, and the one that the read after a 409 has just found open.
- F-T-041-2503: on `foreground` a shown card past its length is marked to be read first, and its count of reads starts anew.

## Tests
- `practiceAnswerUncovered.test.ts`: the three cases; the front card going by Not now, a block or its end; a request that came behind a text; the end of a call's screen; back to the front.
- F-T-041-2502 and 2491: a case for each of the seven faults. No test was weakened; one table got a row.
- 15 deliberate faults, one at a time, each turns a test red.

## Results
- App: 199 suites, 2911 passed, 10 todo.
- `tsc`, `eslint`, `scripts/check.sh`: pass.

## Limits
- Size: 294 changed lines in the two commits, past the 220 of the brief; almost all are tests (the source change is 30 lines).
- "Its length is over" is the app's own counting from the first time it saw the request. A card that the app counts as still alive is drawn on the last word, as before.
- No phone and no real server; the runtime is driven with a stand-in server.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
