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

Checks at this head: 311 of 311 script tests, type check and lint clean, jest phone files 27 of 27, `bash scripts/check.sh` 83 passed and 1 skipped.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
