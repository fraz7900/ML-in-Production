T-041 S7 P5e: the open points of the second review of the asked person's machine

## What this brings for users
Nothing yet. No screen uses the machine.

## What changes (`agent/T-041-s7-p5e-open-points`, on `97c179c4`)
- 2296: `joinOver` carries `silent`. After a block or my own "End call" no text is told. A block with a join out sends no `end` from the machine; the call controller sends it. A block while waiting for the slot, and "Cancel", still send it.
- 2297: a refused join waits 1 s (new timer `rejoin`) within the one 10 s. A free slot reported in that second joins nothing.
- 2298: after a 409, a final word or a list that no longer has the request says "no longer open" at once, and no read is asked.
- 2299: new input `blockFailed`. A block counts at once and its requests are forgotten, not dismissed; `blockFailed` lets them come back with the next list. The yes that the block walked away from stays gone.
- 2301: a test that a failed `read` of the yes in front does not move the clean-up.
- 2302: the random runs notice a missing `end`, count joins of one call, and have silent `joinOver`, refused blocks and slot reports right after a refusal.
- 2300: the list below.

Rules changed on purpose in existing tests: a block with a join out no longer expects `end` (2296); after a refusal the next join comes on the `rejoin` timer, not on the next free slot (2297); `joinOver` in a test now says `silent: false`.

## What P6 must keep (head of `answerMachine.ts`)
1. `accept`, `readCall` and `end` each get a limit of 10 s and then answer `failed`. The accept is aborted on the `limit` timer of a yes that is still wanted.
2. After "Cancel" or a block the accept on its way is not aborted, and its `limit` timer keeps running.
3. A timer set again replaces the one of the same name and request.
4. `join` is answered at once and in order: false gives `joinRefused`, then `callSlot`. After true exactly one of `joined` and `joinOver`. A call read as ended reports `joinOver` first. `joinOver` is `silent` after a block (`onOver(blocked)`) and after `hangUp`.
5. An `end` for a call whose join is out also takes back the slot, without an ended screen and without a second "End": the controller needs a way for that (built in P4). After a block with a join out the controller ends the call and frees the slot.
6. `now` and `startedAt` come from one clock that never goes back.
7. `callSlot` describes other calls only; the call's screen counts as `talking` until closed.
8. Each reply goes back under the name of its effect. One read of one kind for a request at a time.
9. The two words of a join may come before `joinPractice` has returned: keep the new state before performing the effects, and feed inputs one at a time.
10. `join` names only the call. `joinPractice` also needs the call as read, the request and the name: keep the view of `accepted` (up to 10 s old at the join) or read the call again.
11. Report `callSlot` `talking` before `joined`, or the next card is drawn at once.
12. A block the server refuses for good (4xx) is told with `blockFailed`, unless the person is blocked anyway.

## Limits
- A block the server refuses while a join is out: the controller has already heard of it; whether it then keeps the call is P6's choice. The machine has walked away.
- The random runs hardly reach a refusal after the 10 s with a join out; a fixed test holds it.

## Faults
Each turned a test red: silent ignored; block sends End with a join out; block never sends End; no pause on a free slot; rejoin lost on a busy slot; no rejoin timer; net without End; no settle; settle keeps the read; block dismisses; blockFailed keeps the block; blockFailed reads nothing; blocked before the final word. The random runs alone notice: net without End, no pause at all, late accept forgotten.

## Results
All app tests 174 suites (2435 passed, 10 todo); lint, typecheck and `scripts/check.sh` pass. No backend suite was run. In one full run `__tests__/phoneCallTest.test.ts` (T-039, not touched here) failed once; alone and in the next full run it passed.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
