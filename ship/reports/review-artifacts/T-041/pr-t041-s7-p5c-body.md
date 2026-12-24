T-041 S7 P5c: fixes to the machine of the person who is asked

## What this brings for users
Nothing yet. Nothing uses the machine.

## What changes
The first commit is the reviewer's reproductions as tests, red on `974afbcd`.
- **F-T-041-2211:** one 10 s for the slot, started once and never anew. After a join, `joined` or `joinOver`: `joinOver` says "The call could not be set up." and sends no End. A safety net: 25 s from the join without either word, the same text and one End.
- **2212:** a 200 without the marker, or false, means the call is already over: "could not be set up", no join, no End.
- **2213:** when the request is no longer known (final word or list), an older read that says `pending` gives "This request is no longer open."
- **2201, 2202:** an older list is not taken; a blocked asker is remembered for the run, so nothing of theirs becomes a card.
- **2221:** the clean-up reads with its own effect `readAfter` and takes only the input of that name.

## Rules changed on purpose, and the tests that changed with them
- A join effect now comes with the `net` timer.
- 200 without the marker: was "the card goes without a text" (the plan's row was wrong; another phone gets 409).
- A slot that turns busy with a join out no longer makes a second join: after `true` the call controller decides.
- A list asked for after a block no longer brings the blocked person's card.
- The clean-up's read is `readAfter`, not `read`.
- The reproduction of 2212 as written by the reviewer passed `undefined` to a parameter with a default and so sent a marker; mine sends none.

## Tests and faults
`__tests__/practiceAnswerReview.test.ts` and additions to the others. Each fault turned a test red: each wait starts 10 s anew; deadline with a join out forgotten; used-up wait starts again; no safety net; net fires beside a waiting slot; over sends an End; over ignored; busy after a join waits again; 200 without marker silent; older read brings a gone request back; older list taken; blocked asker's event taken; clean-up takes the front's read.

## Results
- The tests of the machine pass; typecheck and lint pass. All app tests run at the head of P5d.

## Limits
- No unblock input: a person unblocked during a run shows as a card only after the app restarts.
- "Not now" is still sent once and a card is not read before it is drawn (P5a2).

## What P6 must keep
See P5d.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
