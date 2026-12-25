T-041 S7 P5a2: a card is read again, and "Not now" has three tries

Branch `agent/T-041-s7-p5a2-card-reads`, on top of P9c (`7b46196b`). The last piece of the asked person's side. The practice screens stay switched off.

## What this brings for users
- A card does not stand for ever. When the time of its request is over, the app asks the server again, and the card goes if the request has ended.
- After a call or a ring, a waiting card appears only once the server has said that it is still open. So does a card that waited behind another until its time was over.
- "Not now" is tried three times, also when the phone is online again.

## Changes
- `answerMachine.ts`: **rule 2**: one read 2 s after the length of the front card's request, then every 10 s, six in all, then the card goes; the length counts from first sight. Only the card in sight is read (no call, no ring, no yes).
- **Read before shown**: after a call or a ring every known request is marked, and it is drawn only after a word asked for from then on (card read, list or event). While the read is out nothing is shown; a failed read tries again by the same rule. An answer to a read sent before the call is not believed and the card is read again at once.
- **A card that a list brings back** after it was given up is shown on the list's word (it is as new as a read), read 2 s later and six times again. This is how the brief's sentence about such a card was read; it is the one point where "whose length is over when it comes to the front, is read first" is not applied.
- **"Not now"** goes through the clean-up list of `answerLeave.ts` (3 tries, pauses 1 and 2 s, `online`). A 409 makes it read the request, as for a given-up yes.
- **Runtime, all the changes:** one new case in `AnswerRuntime.run`, `readCard`, which calls `api.one` and feeds `cardRead` or `cardFailed`. The new timer `card` goes through the existing `setTimer`. The request's own 10 s limit is enough.
- The two sentences "known, not a finding" of P6's reviews (the fresh read of a card after its length, and of a request that was hidden by a call) are closed by this.

## Tests and faults
- `practiceAnswerReads.test.ts`, taken over from `604f300c` and adapted to the machine of today; two cases for the runtime in `practiceAnswerJoin.test.ts`; the random test now answers the card reads and checks that none is sent for a card out of sight.
- Existing tests changed because behaviour changed: after a call, the card needs a read first (`practiceAnswerCards`, `practiceMeeting`, `practiceOwnAndName`); the next card's timer now stands beside other effects (`practiceAnswerCards`, `practiceAnswerLeave` filter it out).
- 19 deliberate faults, all red.

## Results
- Full app: 196 suites, 2855 passed, 10 todo.
- `tsc`, `eslint`, `scripts/check.sh`: pass.

## Limits
- No phone, emulator or server was used.
- A list or event that confirms a card while its card read is still out shows it at once; its timer starts then and again when the read answers.
- Size: about 150 lines of source; with the tests about 375, past the 300 of the brief.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
