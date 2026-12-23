# T-039 S4.4h: the last narrow pass of the phone test command (D-437): exactly the open points, nothing else

You built S4.4f; the second Astra round confirms all thirteen original cases. What is left: F-T-039-905, 911, 1181 to 1184 in `data/reviews/phone-command-astra-r2.json`, the script `ship/reports/review-artifacts/T-039/phone-command-astra-r2/checks.mjs` (main checkout), and what the fresh Opus review found (the message names it). First your plan in at most eight lines, then go straight on unless something does not fit.

- **Base:** new branch `agent/T-039-s4-4h-last-pass` from `65d3780e`, in the folder named in the message.

**Look for the one rule behind the points, not for six patches:**
1. **A run that is stopping, or that cannot write its note, begins nothing.** One small gate that every beginning passes (database, backend, Metro, mapping, install, app start): it looks at the stop signal and at the last write of the note directly before the act, after every wait. (905, 911)
2. **A note says what is intended only after it was really written;** if the write fails, the memory goes back to what the file says, and nothing later writes the intention by the way. (1184)
3. **What this run never did, it never undoes:** the clean-up of the app is registered directly before the first act on the app (install or start), not before the look at it. (1182)
4. **Every removal compares the present target directly before it,** also in `--stop`, for each port; if the look fails, the item stays. (1181)
5. **After its time is up, a clean-up step can do nothing any more:** no further command and no write to the note; the guard of the folder is let go only when nothing of this run can act any more, or the late part is made harmless (its own token of the run, compared before each write). (1183)

## Tests
The reviewer's script as red tests first (all its cases, also those that pass). For rule 1 a table: each beginning, once with Ctrl-C and once with a note that cannot be written, during the wait directly before it: nothing begins, the clean-up is right. For rule 5 the late answer at each step of the clean-up. Then the thirteen cases of round 1, the 24 endings, and your breakages.

## Limits
- About 260 lines with tests; past 310 tell me at that moment. No other changes; 1041 to 1045 stay out.
- No phone, `adb`, Docker, Metro or LiveKit. Checks, commands, scratch, one push, text (`data/pr-t039-s4-4h-body.md`), short final message as before.
- After this pass two fresh reviewers look at the whole command once more; an open MAJOR then goes to the user.
