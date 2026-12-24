T-041 S7 P5b1: "Yes, start the call"

## What this brings for users
Nothing yet. No screen, no timer, no request. Nothing uses the new code.

## What changes
- New `practice/answerYes.ts` (rule 3), a part of `answerMachine`.
- One accept, repeated after 1, 2 and 4 s on no network or 5xx, 10 s in all.
- Own accept: one join. Another phone has it: the card goes without a text, no join, no end.
- 409 `conflict`: the request is read. Still open: the card again, "not during another call". Over or 404: no longer open.
- `not_available`, `practice_off`, `email_not_confirmed`, 404: their text, no repeat.
- While a yes is answered, or its text is up, no card is drawn.

## Decided rules used here
- Yes taken but the slot is not free, or `joinPractice` says false: wait up to 10 s for `free`, then "The call could not be set up." and end the call once. Only because this session accepted it and never joined. The other call is not touched.
- 429 or another failure (400, 401) to the yes: "The call could not be set up."
- A reply that cannot be read: the same yes once more; a second one: "could not be set up".
- After 409 the read is repeated inside the same 10 s.
- A text is up: the next card only after `close`.

## Tests and faults
`__tests__/practiceAnswerYes.test.ts`, each row of rule 3's table. Each fault turned a test red: 5xx not repeated; pauses changed; retry beside a request on its way; limit does nothing; unreadable told as not possible; unreadable repeats for ever; 409 taken as a plain failure; 404 and `not_available` told as failure; own state not told; ownership marker not checked; answered requests come back; open request told as closed; read 404 retried; joins beside another call; joins twice; no end when the slot stays taken; refused join not tried again; close ignores the step; a reply about another request taken.

## Results
- The new tests, those of P5a1 and `surface.test.ts` pass; typecheck and lint pass.

## Limits
- **No "Cancel" after yes, a block does not stop a running yes, and giving up sends no clean-up**: P5b2. The one `end` of a join that could not happen is sent once, without retries.
- No reads of rule 2 yet (P5a2).

## What P6 must keep
- The practice accept has no 10 s break-off of its own: abort it on the `limit` timer.
- After `joinPractice` returns false: refresh the calls and report the slot with `callSlot`.
- `callSlot` describes other calls only, never the call of this request. The call's screen counts as `talking` until closed.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
