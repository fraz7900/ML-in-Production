## T-039 S4.4d, part 1a: reading what the phones say

Development tooling for the two-phone test. Pure logic: it starts nothing and talks to no phone. The verdict (part 1b, `agent/T-039-s4-4d1-verdict`, on top of this branch) is its first user.

- `scripts/phone-line.ts`: strict reader of the phone's line, format version 1. Anything else is dropped unread; invalid lines are only counted; lost lines and a restart are found.
- `scripts/phone-audio-dump.ts`: three answers from `adb shell dumpsys audio` (our app recording and not silenced, communication mode, speaker off), each with "unknown". No text of the dump leaves the file.

### Limits
- The dump wording comes from Android's source (android12 to android16). It has not been compared with a dump of a real phone; the test texts are invented.

### Checks
Run on this branch and 1b together: scripts type check, `npm run typecheck`, `npm run lint`, the script tests, the phone tests in `apps/mobile`, `bash scripts/check.sh`. 12 protections of the two readers taken out one at a time in a copy, with the tests of both parts: each turns a test red.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
