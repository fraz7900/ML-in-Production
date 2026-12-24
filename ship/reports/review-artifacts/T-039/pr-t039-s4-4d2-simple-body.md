## T-039 S4.4d2: a disturbed run does not count (D-457)

### What changed
- **Disturbed run.** Two clock answers of a phone that do not fit, or the computer's steady and wall clock moving apart by more than 1 s between two looks (made every 500 ms), end the run's value. The record says `disturbed` (reason, between which moments) at its top; lines, dumps and server facts carry no time; the person is told at once and again at the end.
- **Undisturbed run.** A line's time lies between the two answers around it, widened by 500 millionths of their distance, at least 50 ms. No time without an answer on both sides, or when they are more than 60 s apart.
- **Removed:** the code that computed times around set clocks, `clock.jumped` and `clock.untrustedFrom`.
- Only a new, valid line of the app counts as a line of the log. Calls and block are read by one statement. A phone is present only when `get-state` says `device`. The recording does not begin when its note cannot be written. Of a rejected line only the stamp is kept. The part file is new, exclusive and owner only. The log is read again from a time rounded down.

### Tests
- New or changed cases for F-T-039-1601 to 1609, 1610, 1611 and 1704; random clock worlds (seeded) for the time of a line.
- 15 deliberate faults: 14 turn a test red. Dropping the exclusive flag of the part file is not noticed: its name is random, so no test can put a file there first.
- All phone script tests (293), the scripts' type check, lint, the three jest phone files (26), `scripts/check.sh`.

### Limits
- A clock set AND set back between two answers is not noticed. Neither is a phone clock set after the last answer the phone gave.
- The one-statement query was not run against a live Postgres. No real phone or adb was used.
- A disturbed record cannot be shown by the table on this branch; the table branch handles it.
- Line 1723 (rounding down) is covered by the 1611 case.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
