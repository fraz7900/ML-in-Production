## T-039 S4.4d, part 1a: reading what the phones say

Development tooling for the two-phone test. Pure logic: it starts nothing and talks to no phone. The verdict (part 1b) is its first user.

- `scripts/phone-line.ts`: strict reader of the phone's line, format version 1. Anything else is dropped unread; invalid lines are only counted; lost lines and a restart are found.
- `scripts/phone-audio-dump.ts`: three answers from `adb shell dumpsys audio` (our app recording and not silenced, communication mode, speaker off), each with "unknown". No text of the dump leaves the file. Mode and speaker are answers about the whole phone, not only our app.

### After review
The changes are the top commit of `agent/T-039-s4-4d1-verdict`, above part 1b.
- F-T-039-1101: a recorder with `no config` no longer hides our entry; an active one keeps a "no" from being said.
- F-T-039-1102: the same line twice is skipped; a number or a phone time that goes back is a restart.
- F-T-039-1105: the reader takes the message of a log line, with the prefix at its beginning. Part 2 passes only messages of the tag `ReactNativeJS` from our own process. A key given twice in one object is still taken (the last wins): the app writes each line from one object.
- F-T-039-1103: every kind of line is tested as strict.

### Limits
- The dump wording comes from Android's source (android12 to android16). It has not been compared with a dump of a real phone; the test texts are invented.

### Checks
As in part 1b; the checks ran on both together.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
