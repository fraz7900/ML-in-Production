# T-041 S7 P6d: asking a person whose request I put away draws their card again

Branch `agent/T-041-s7-p6d-asked-again`, on top of P5a3 (`1cb09e69`), head `f185764e`. F-T-041-2417. The practice screens stay switched off.

## What this brings for users
I said "Not now" to B, and B's request is still open. When I then ask B myself, B's card is drawn again instead of the screen closing with nothing.

## How the word reaches the card
1. `askMachine.conflicted`, reached only by the list read after my create's 409, finds B's `pending` request to me and emits `askedTheirs` with it.
2. `PracticeRuntime` hands it to `askedTheirs`, wired in `practiceScope` to `answer.askedAgain(request)`.
3. `answerMachine`, input `askedAgain`: the request leaves the put-away ones and is taken in like any open request.

No other list or event leads to this input.

## Behaviour
- The card's first second counts anew, and it has the usual reads.
- A "Not now" the server has not heard of is not tried again. One already on its way cannot be stopped; if it gets through, the card goes.
- The card stays away if B is blocked, or while a call of my own "Yes" to it may still have to be cleaned up.
- With another card in front, B's waits behind it like any other ("1 more request").

## Tests and faults
- `practiceAskedAgain.test.ts` for both machines; two cases end to end through the real factory in `practiceScope.test.ts`.
- 9 deliberate faults, one at a time, each turns a test red.

## Results
- App: 200 suites, 2923 passed, 10 todo (run before the last correction of one new case; that file passes on its own).
- `tsc`, `eslint`, `scripts/check.sh`: pass.

## Limits
- Size: 162 changed lines, past the 100 asked; about 40 are source.
- No phone and no real server.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
