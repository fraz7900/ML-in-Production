# T-039 S4.2e: the last narrow pass of the phone screens (D-438): exactly the open points

You built S4.1 to S4.2d. The second Astra round: ten of twelve earlier points are fixed; open are F-T-039-1141, 1144 and 1261 to 1267 in `data/reviews/phone-screens-astra-r2.json`, with tests in `ship/reports/review-artifacts/T-039/phone-screens-astra-r2/` (`README.md`, `controls.test.ts`, `review.test.ts`; main checkout). The fresh Opus round is still running; I send its findings as soon as they are here. First your plan in at most eight lines, then go straight on unless something does not fit.

- **Base:** new branch `agent/T-039-s4-2e-last-pass` from `34b097c3`, same folder.

**Two of them first, because they touch the call itself:**
1. **1141:** while a Block is on its way, and after it, Call is not offered: a Block counts from the tap; if it fails, the panel asks the server again before it offers Call. Any consent read that began before the newest knowledge is thrown away, whatever the order.
2. **1263:** "two refusals in a row" means in a row: every other answer or error in between starts the count anew.

**The report to the computer, against the locked format and the REAL controller (not a fake with a constant `gen`):**
3. **1261:** `c` counts the call attempts of a person, not the controller's inner steps; one call has one number from calling or ringing to ended, its `why` is right for End on this side, and the last reading is written.
4. **1262:** a short absence of the other person writes no new phase (D-435).
5. **1266:** "I hear the other side" can be tapped in the first AND in the last minute: after the first tap "Noted.", from 240 s on the button again ("Still hearing the other side? Tap once more."). The person must see that it is wanted.
6. **1264:** an entry that cannot be read gives `null` for its value; no error of a reading leaves the report.
7. **1265:** only a person's tap writes a tap line. **1144:** one read at a time, with the request really cancelled or not repeated before it has come back. **1267:** no address on the screen.

**The lesson again:** the tests of the report ran with a controller that is kinder than the real one. Run the whole call once with the app's real `CallController` and compare ALL lines of both phones with a list written by hand from the format: a good call; End by the other side; no answer; a lost connection; Block; two calls.

## Limits
- About 280 lines with tests; past 330 tell me at that moment. No change in `src/` without asking.
- If the format does not fit somewhere, tell me; it is locked, and the reader is being corrected at the same time (S4.4d1 fix 1).
- Checks, commands, scratch, one push, text (`data/pr-t039-s4-2e-body.md`), short final message as before, with the changed lines of the table of words and taps.
- After this pass two fresh reviewers look at all screens once more; an open MAJOR then goes to the user.
