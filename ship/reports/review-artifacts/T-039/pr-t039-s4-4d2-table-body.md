## T-039 S4.4d2: the table and the readers' page for a disturbed run (D-457)

### What changed
- The part-A branch is merged in (ordinary merge; one conflict, in `phone-recorder.ts`).
- A disturbed record prints two lines: `!! DOES NOT COUNT: <reason>` and that the hint is "not known". No rows. A `disturbed` mark that is not understood makes the file unreadable, not judged.
- The clock row loses "jumped" and "could not be trusted from". The readers' page says that such a run is repeated and what is not noticed.
- While a run is disturbed, nothing more is said about the call ("phones are ready", "recording is complete").
- Test records now have a clock answer every 30 s (two answers more than 60 s apart give no time), and one test record has a set clock. One printed gap is 5.050 s instead of 5.000 s: that is the drift margin.

### Tests
- All phone script tests (326), the scripts' type check, lint, the three jest phone files (28), `scripts/check.sh`.

### Limits
- No real phone, adb or live database.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
