## T-039 S4.4d2-b1: the table of a record, and `--show` (D-450)

On `agent/T-039-s4-4d2-fix1` (`5e2336da`). `scripts/**` and one line of the jest list; no package. 464 lines added, 5 removed: over "about 400", agreed with the orchestrator, because the table also shows what the reviews of the recorder asked the record to hold.

**What it does**
- After a run the command prints a table of the record, then the program's hint, then which file to give the orchestrator.
- `npx tsx scripts/phone-call-test.ts --show <file>` prints the same for an earlier record. It takes no lock and touches no phone.
- Per phone: lines and lines lost; when the log was read and why each stretch ended; the two words of the clock and the lines without a known time; then what was seen for each rule, with counts, the longest gap and the last readings before End and Block.
- The table judges nothing. The hint stands below it, never above.

**Where something is not known**
- A line without a known time is kept (its durations come from the phone's own `t`), and no dump or tap is placed by it.
- If such a line belongs to a call, the program gives no hint and says why: its numbers would be nonsense.
- What the first look at the database found is shown as "already at the first look", not as a change.
- The server's answers count only when they were read after what they are about.
- Rule 6 rests on a standing block (ruling on F-T-039-1587).

**Tests** (`phone-show.test.ts`): a healthy run; a line without a known time; the reading and clock rows; a connection dead before the tap and a microphone off just before it; faults as numbers; missing server answers; `--show` with a good file and with files it cannot read.

**Not tried:** no record of a real run exists yet; all records here are made by the recorder's own code from the hint's test world.

Checks at this head: 311 of 311 script tests, type check and lint clean, jest phone files 27 of 27, `bash scripts/check.sh` 83 passed and 1 skipped. (`d26fb375`, with the recorder's last pass merged in: 314 and 27.)

### Changed by fix pass 1 of part b (`agent/T-039-s4-4d2-b-fix1-v2`, two commits), after a reader review

`…-b-fix1` (no `-v2`) is an earlier one-commit form with a different reading of 1666 and is not to be reviewed.

| Finding | The table now |
|---|---|
| all | says first: read the lines "!!" and "looked until". What a rule forbids or was not seen has its own "!!" line; a good run has none. |
| 1662 | has per call "looked until": how long before the tap the last reading and dump were, and the longest stretch without each, the edges included. |
| 1661, 1668 | prints times beside their limit to the millisecond, judged before rounding, "close to the limit" within 2 %; energies to three digits; "rose" or "did not rise" with both values; how long the sound energy stood before the tap. |
| 1663, 1664, 1667 | marks the microphone on again after the tap (with the time), "microphone off" said by the app in either call, and a count that fell. |
| 1666 | shows the time until the End tap, not to "ended": each phone at least 298 s, one at least 300 s, as the hint already counted. The hint is unchanged. |
| 1669, 1672 | says when the database was last read; counts lost lines per call; rule 7 counts only the microphone as not understood. |
| 1674 | is tested on the reviewer's 14 records and 6 more, made by the test world (`phone-show.test.ts`, "a bad call cannot look good"). Not tested on their own: unknown energies or bytes hidden, an unknown transport counted as known, "not understood" hidden in rule 4. |

A "lost" just after the other phone's tap, with bytes that rose until then, has no "!!" line: the server closing the room looks like that.

Not settled by the table: a sound energy that stands for less than the 60 s of rule 3 gets a "!!" line from 15 s on, not a FAIL. The regular expressions of older table tests follow the new formats. No real record has been seen yet.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
