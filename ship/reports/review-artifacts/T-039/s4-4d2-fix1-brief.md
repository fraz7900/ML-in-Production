# T-039 S4.4d2, fix pass 1 of the recorder (a1 to a3)

Two fresh reviews: a1 FAIL (F-T-039-1581 to 1588), a2+a3 FAIL (1621 to 1626). Main checkout, read only: `data/reviews/s4-4d2-a1-opus-r1.json`, `s4-4d2-a23-opus-r1.json`; probes in `ship/reports/review-artifacts/T-039/s4-4d2-a1-opus-r1/` and `s4-4d2-a23-opus-r1/`. Both found the same main fault by themselves: **the record does not say when we were really looking.**

Where: ONE commit series on a new branch `agent/T-039-s4-4d2-fix1` on top of `58ab1a6b`; b1 and b2 take it in afterwards. The reviewers' probes first as red tests.

1. **1582, 1621: when did we look?** For each phone the stretches in which the log reader was really reading: from when to when, and why it ended (cable, ended by itself, ended by us). A reader that delivered nothing at all says so. If a reader ends and does not come back, or no line has come 20 s after the app was opened, the person is told at once. "read" as one word for the whole run goes.
2. **1581: never narrow and wrong.** A line whose time is not enclosed by two clock samples that fit together gets "time not known" (with the raw stamp). Take a last clock sample AFTER the last line is read, also on Ctrl-C, with a short limit. A clock set back and forth between two samples cannot be seen from the samples alone: use stamp minus `t` for it, and say what still cannot be noticed.
3. **1583 to 1586, 1588** as already told.
4. **1622:** the port check gets the short limit that the other adb calls of the recorder have; clock samples and Ctrl-C never wait for it. **1623:** closing the database client has a limit; clean-up begins in any case.
5. **1624:** tests for the exact options of `logcat` and `date`, for a step 7 that records nothing, and for the others of the 14 that would spoil a run without a word.
6. **1625:** after a crash `--stop` ends the log readers that the run noted (number and start time, as for the other processes), or says plainly that they may still run. **1626:** the record says if local files differ from the commit.

Limits: about 260 lines with tests; past 320 tell me at that moment. Everything else as in `s4-4d2-brief.md` (checks, commands, scratch, the user's phone test). Text `data/pr-t039-s4-4d2-fix1-body.md`: per finding what changed and the test that shows it. Then b1 and b2.
