# T-039 S4.4c: tests for breakages that left the tests green (tests only)

For F-T-039-894, 927 and 1006. New file `scripts/phone-test-more.test.ts` with its jest entry; no product code changed.

Covered: the owner comparison and the other five points of 1006; a mapping removed after a refused add; a failed LiveKit stop; `--stop` after a failed force-stop, list or removal; ports and app noted before the phone is touched; Metro's number reported before it is ready and its log written; `adb`'s own group and time limit; the phone's mark in the note (salt, no serial); the filter on screen lines.

## No test
- Exit code 3 leaving LiveKit in the note: nothing anybody could notice. `--stop` then asks the script with this run's owner, which stops nothing that is not its own.

## What the screen-filter test can show
No ordinary line carries foreign text today, so the test puts a serial into the one field a caller can change, the path of the Metro log.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
