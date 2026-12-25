# T-041 S7 P5a2: the card is read again (the last piece of the asked person's side)

The user has answered question 17 with a (D-482): you may write **your own earlier text (02610869) into the one file `apps/mobile/src/practice/answerMachine.ts` with your normal edit tool**. Not covered: the blocked `git show … >` command, any way around the guard, any other file. Read the old text with `git show 02610869:<path>` printed to you, without a redirect.

The machine has changed much since then (P5b to P5e, P6, P6c, P9c): take the idea, not the old lines blindly.

Branch `agent/T-041-s7-p5a2-card-reads` on top of P9c's head; your red tests of `604f300c` are taken over as far as they still fit. About 210 lines, past 300 tell me.

1. **Rule 2** (plan 2.2, section 10 point 10): one read 2 s after the length of the shown request is over, then every 10 s, at most six times, then the card goes; the length counts from first sight, never anew; only the card on the screen is read. A card that a list brings back gets one read after 2 s and up to six again.
2. **Read before shown** (plan 10, points 1 and 10; the table "Meeting", row "A request arrives during a call"): a request that was hidden by a call or a ring, or whose length is over when it comes to the front, is read first and shown only if it is still `pending`. Nobody sees a dead card, not even for a moment; while the read is out nothing is shown for it, and a failed read shows nothing and tries again by the same rule.
3. **"Not now" has 3 tries**, also at `online`; then the server ends the request.
4. The runtime (P6) needs what for it? Reads and timers exist; name every small change there in the text.
5. Tests: one for each line above with one deliberate fault; the two sentences "known, not a finding" in P6's reviews are thereby closed: say so in the text.

Checks, commands, text (`data/pr-t041-s7-p5a2-body.md`) and finish as before; the full app run once.
