# T-039 S4.4d2, part b, fix pass 1: a table that cannot make a bad call look good

A fresh Opus played one of the two readers with 14 records: 7 records with a broken or unknown rule could not be told from a good run. FAIL with 7 MAJOR (F-T-039-1661 to 1667) and 7 MINOR (1668 to 1674): main checkout, read only: `data/reviews/s4-4d2-b-opus-r1.json`, the records and scripts in `ship/reports/review-artifacts/T-039/s4-4d2-b-opus-r1/`.

Branch: new `agent/T-039-s4-4d2-b-fix1` on your newest b2-v2 (with the recorder's last pass merged in).

## The three rules behind all of it
1. **Every row says until when it looked.** For each phone and call: the last reading and the last dump before the tap, with their AGE at the tap, and the longest stretch without a look between "connected" and the tap, the edges included. Nothing seen = "not seen", never an empty or good-looking cell. (1662, 1665, 1669, 1672)
2. **Nothing is rounded over a limit or down to nothing.** Values beside their limit, limits compared with the unrounded value; a value within 2 % of its limit is marked "close to the limit"; energies in a form that shows small ones (three significant digits); a rise is shown as "rose" or "did not rise", with both values. (1661, 1668)
3. **Whatever happened that a rule forbids has its own line,** also when it happened only once and also in the call with Block: the microphone on again after the tap (with the time), "microphone off" said by the app, a count that fell, the second call missing on one phone, sound claimed in the 30 s line without a rise. (1663, 1664, 1665, 1667, 1673)

## The page for the readers
- **1666, my ruling:** as in the accepted plan: the 300 seconds count from the later "connected" to the first End tap. Page, table and hint say the same.
- **1667:** a falling count makes that stretch "not known". **1670, 1671, 1672:** the three missing limits, the sentence about missing lines, rule 7 on Android 10 and 11.
- Add at the top: "First look at the line 'looked until' of each phone. A good value that was last seen long before the tap says nothing about the end."
- It stays at about one page; if it gets longer, leave out what a reader does not need to decide.

## Tests
- The reviewer's 14 records become a fixed set in the repository (small, made by the program's own test world, not the big files): for each the table's lines that show the fault. **For every bad record one line must differ from the good run in a way a reader cannot overlook.** That table of cases is the heart of this pass.
- "Complete" is said only when both phones' second call has begun and ended and 15 s have passed. (1665)
- Of the 16 faults that stayed green (1674) those that would mislead a reader.

## Limits
About 330 lines with tests; past 390 tell me at that moment. Everything else as in `s4-4d2-brief.md`. Texts of b1 and b2 brought up to date. After it a fresh Opus and a fresh Astra each play a reader again, with records of their own.
