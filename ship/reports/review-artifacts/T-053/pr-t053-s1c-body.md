# T-053 S1c: the six open points of S1b

**CRITICAL** (`auth/**`). Branch `agent/T-053-s1c-open-points` from `1f5cc9e9`, head `4ff6e61c`. Nothing here suspends anybody (D-491).

- **F-T-053-121:** the database keeps an end only if the contract can say it: from 2020 to the year 9999 in UTC, which also leaves out both infinities. Changed in migration 035 itself, which is on no main branch and no server. A local database that already ran the old 035 keeps the old check.
- **F-T-053-122:** the README says that only a suspension has an end, that a ban clears it in the same statement and that a closing clears both. It gives the SQL to suspend, ban and lift, marked as not for use before D-491 is met; a test runs those statements as written.
- **F-T-053-123:** the comment at the renewal no longer says that renewal and sign-out are all.
- **F-T-053-124:** the scan finds all four spellings tried, except two it names in its head: a name that holds neither the number nor `UNAUTHORIZED`, and a second use of a constant. The one line left out is the second look's own check, by file and whole text. A `//` inside a string no longer hides the rest of the line.
- **F-T-053-125:** a test holds the time given to the second look between 0.9 and 1 second.
- **F-T-053-126:** the ringing call of `suspended.test.ts` rings for a day, set in the database, so its cases no longer depend on the speed of the run.

## Checks
- Red first for 121 and 122. Deliberate faults, each red: no lower bound, no upper bound, the README's ban keeps the end, a 401 behind an address, a second look with 30 seconds. 123 and 126 have no fault of their own.
- typecheck, lint, `check.sh` pass. Full backend suite, run once with no other: 185 files passed, 1 skipped; 2677 tests passed, 10 skipped. `test:e2e` was not run: not asked for this slice.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
