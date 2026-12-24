T-041 S7 P5b2: "Cancel" after yes, a block, and the clean-up

## What this brings for users
Nothing yet. No screen, no timer, no request. Nothing uses the new code.

## What changes
- New `practice/answerLeave.ts` (rule 4), used by `answerYes`.
- "Cancel" closes at once. The reply on its way is waited for: mine, the call is ended. No clear reply: decline; on 409 read the request and the call, and end only what this session accepted.
- A block of the asker while the yes runs or before the join does the same, without a text.
- Giving up ("The call could not be set up.") now cleans up in the same way.
- Two assertions of P5b1 changed with that: after 429, 400 and 10 s a decline goes out, and a late own accept is ended.

## Decided rules used here
- Each clean-up step: 3 tries, pauses 1 and 2 s, also at `online`, then given up (the server runs out the request, or ends the call that was never joined).
- What is being cleaned up is its own list: the next card shows and works at once. It never comes back as a card, whatever a list says.
- A block that arrives by an event from my other phone counts the same.
- A call is ended only because this session accepted it and never joined. Another call in the slot is never touched.

## Tests and faults
`__tests__/practiceAnswerLeave.test.ts`. Each fault turned a test red: another phone's call ended (accept, read); ended call ended again; end sent twice; clear refusal declines; unclear reply not declined; limit ignored while waiting; 409 on decline taken as the end; four tries; timer or online sending beside one on its way; online does nothing; decline reply not heard; giving up without clean-up; cancelled card comes back; cancel without waiting for the reply; cancel while joining only declines; block leaves the yes running; block of another stops the yes; online does not clean up.

## Results
- The tests of P5a1, P5b1, P5b2 and `surface.test.ts` pass; typecheck and lint pass.

## Limits
- "Not now" is still sent once and its card is not read before it is drawn: P5a2.
- A late accept reply that arrives after the clean-up has been given up is not heard. P6 aborts the accept at the limit.

## What P6 must keep
- `readOne` and `readCall` answers come in as `read` and `callRead`; failures as `failed` with `of` = `read`, `readCall`, `decline`, `end`.
- Timer `leave` belongs to one request: a timer set again replaces the one of the same name and request.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
