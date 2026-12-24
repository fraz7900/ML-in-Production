## T-039 S4.4d2: the table and the readers' page (D-457, D-459)

### What changed
- The part-A branch is merged in (ordinary merge).
- A disturbed record prints two lines: `!! DOES NOT COUNT: <reason>` and that the hint is "not known". No rows.
- One source for the marks: for every rule and phone that the hint does not pass, a `!!` line under the first line gives the rule's name and the hint's reason. The table's own marks that repeated the hint are gone. What the hint does not see stays marked: lost lines, a log that was never read or could not be placed, a dump or reading that was not looked for, a long stand of the sound energy, lost port mappings.
- The hint is stricter where it was too kind: an end before the tap, "lost" with an old last reading (over 7 s), another sound mode after the tap, a third or lost call, a call the server does not know.
- The table shows the sound energy at each "I hear" tap, measures a time without growth as the hint does, names the phone that tapped first, and says "BEFORE" for an end before the tap.
- "Look at its cable" comes 20 s after Block, not before the run's normal end.
- Readers' page: a good run has no `!!` line, except on Android 10 and 11; a connection that died in the last 7 s before the tap cannot be seen.

### Tests
- A test holds for every record in the set: the rules marked are exactly the rules the hint does not pass.
- All phone script tests (349), the scripts' type check, lint, the three jest phone files (28), `scripts/check.sh`.

### Limits
- No real phone, adb or live database.
- The lost-lines mark says again what rule 0 says.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
