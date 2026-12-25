## S9b: words in a report, fix pass 1 (branch `agent/T-053-s9b-fixes`, from `d9eec346`)

### What this brings for users
- Words typed about a person in a chat or on a profile are no longer lost when that person rings and the ended call is closed.
- After a new report about the same person from the same place was sent, an older one that was clearly refused is gone. An older one whose fate is unknown stays, and says that it is an earlier version before "Try again" can send it.
- A report that turns out to have arrived late says its thanks. Words typed since then stay.
- Words over the limit that the app itself refuses are said to be too long.

### Which "Close" empties words

| Button | Whose words | When |
|---|---|---|
| "Close" on an ended call or a ring | the person of that call | only if they were typed or shown in the form on that call's screen |
| "Close" of the panel over a practice request's card, and Android's back button there | the person of that request | only if they were typed or shown in that panel |
| "Close" on a line of the box at the lower edge | the person of that line | only if the field still holds the words of that report |
| "Report" (open and shut), leaving a profile or chat | nobody's | never |
| (no button) a report was sent | the person reported | only if the field still holds the words that were sent |
| (no button) sign-out | everybody's | always |

### Changes
- The box remembers in which forms the words of a person were typed or shown, and which unsent reports were clearly refused.
- "Older" and "same place": sent from a form before the newer one; same person, same screen (profile, chat or call), same message or call. A different category counts as a newer version too.

### Older tests whose expectation changed
- `t033-s3f` (821, 841): the box still holds both older reports and shows each, now with the "earlier version" sentence.
- `t041-s5e` (a report that arrives late): it now says its thanks instead of nothing; it still never says "Blocked".
- `reportWords`: where a test put words in directly, it now also says in which form they were shown.

### Tests and faults
- The reproductions are the first commit and failed there.
- 31 faults put into the code on purpose, each caught by a test.

### Results
- Type check and lint clean, the report tests pass. The full run was done once, on the branch above this one (see there).

### Limits
- Everything is held in memory only, as before.
- Not tried on a phone.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
