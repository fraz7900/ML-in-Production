## T-039 S4.4d2: the table and the readers' page (D-457, D-459, D-460)

### What changed
- The part-A branch is merged in (ordinary merge).
- A disturbed record prints two lines: `!! DOES NOT COUNT: <reason>` and that the hint is "not known". No rows.
- One source for the marks: for every rule and phone that the hint does not pass, a `!!` line under the first line gives the rule's name and the hint's reason. The table's own marks that repeated the hint are gone. What the hint does not see stays marked: lost lines, a log that was never read or could not be placed, a dump or reading that was not looked for, bytes that did not rise just before a tap, a long stand of the sound energy, lost port mappings.
- The hint is stricter where it was too kind: an end before the tap (on a phone or at the server), "lost" with an old last reading (over 7 s), another sound mode after the tap, a third or lost call, a call the server does not know, and a microphone on outside the two calls (rule 7, D-460).
- On Android 10 and 11 the reason is that this Android does not name the sound mode, beside any other reason.
- The server's two calls are matched to the phones' calls by time.
- The table shows the sound energy at each "I hear" tap, measures a time without growth as the hint does, names the phone that tapped first, says "BEFORE" for an end before the tap, gives the end word of a call that never connected, and counts the looks outside the calls.
- "Look at its cable" comes 20 s after Block, not before the run's normal end.
- Recorder (part A's four small points): no text of a log line stays behind the duplicate keys; one reason that is true whether a clock was set or the computer slept; the assumption about late stamps is in the code again; more tests of the clock checks, the database statement and the note.
- Readers' page: a good run has no `!!` line, except on Android 10 and 11; a connection that died in the last 7 s before the tap cannot be seen (15 s where the call ended as "local" or "remote"); only a stand of the sound at the end is marked; lines without a time leave no other rule marked.

### Tests
- A test holds for every record in the set: the marked lines with a rule's number are exactly the hint's reasons.
- All phone script tests (361), the scripts' type check, lint, the three jest phone files (28), `scripts/check.sh`.

### Limits
- No real phone, adb or live database. How long one sound dump takes on the real phones is to be measured first: over about 1.5 s a good run cannot pass.
- The lost-lines mark says again what rule 0 says.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
