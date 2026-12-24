T-041 S7 P2b, part 1: the call controller can join a practice call

## What this brings for users
Nothing yet. Nothing calls `joinPractice` and nothing is shown. No switch is changed.

## What changes
- `CallController.joinPractice({ call, request, onOver })` makes a slot directly in `joining`. It does so only for a call that belongs to the request (id and both people, one of them this account) and only while the slot is free. An ended call whose screen is still up holds the slot; a ring that ran out does not. Otherwise it returns false, and no ring is declined.
- A call read as ended makes no slot: false, and `onOver` is called.
- The room token is repeated as for friend calls (4 tries in 10 s), which covers the 503 right after the accept.
- While this phone has not joined, a server end (403 on the token, `call.ended`, a read) leaves no call screen and calls `onOver`. A block from elsewhere does the same without `onOver`. Block pressed on the "Connecting…" screen keeps the screen, so that a failure is said.
- After joining, everything is as for a friend call.
- A practice slot reads and ends the call through the practice adapter. Sign-out waits for that End.
- Open points of the P1 and P2a review: F-T-041-2101, 2102, 2111, 2113.

## Tests and faults
New `__tests__/practiceJoin.test.ts`. No friend-call test changed.

Deliberate faults, each turned a test red: identity not compared; ended read makes a slot; slot not checked; ended screen counts as free; screenless slot counts as taken; 403 leaves a screen; no word; a server end leaves a screen; a joined call also dropped; ended read ignored; read not compared; block from elsewhere leaves a screen; own Block drops the screen; End through the friend's adapter; practice End not tracked; runtime without the practice adapter.

## Results
- All app tests: 167 of 167 suites, 2373 passed, 10 todo.
- Typecheck, lint and `scripts/check.sh` pass. No backend suite was run.

## Limits
- Not in this part: the call's start and end time in the snapshot, the name, "Someone", and the test that no end reads a profile or the friends. Until then a practice call would be titled "Your friend".
- "Joined" means the room is connected. A failure after the token and before that shows the usual ended screen.
- Nothing was tried against a real server or a phone.

## What P4 and P6 must keep
- `joinPractice` needs the call as read from the server. For the asker, `GET /v1/calls/:id` and its repeats, together with up to 10 s for the token, must fit into the 30 seconds in which both have to join (D-302).
- False means taken, not this request's call, or over; for "over", `onOver` has already been called.
- `onOver` can be called before `joinPractice` returns. It is not called after joining, for a block, for the user's own End, or at sign-out.
- One join for each request is the runtime's job; the controller does not remember earlier ones.
- The accept has no time limit of its own (F-T-041-2112).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
