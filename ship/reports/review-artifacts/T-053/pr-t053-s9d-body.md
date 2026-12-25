## S9d: the keyboard and the buttons of a call that has just come (branch `agent/T-053-s9d-fixes`, on top of S9c)

### What this brings for users
- An open keyboard closes whenever a call's screen comes, whatever was open before: a chat, a profile, the panel over a card, Settings.
- The call's buttons ("Accept", "Decline", "End call", "Close") take no tap in the first half second after the screen, or a new state of it, has appeared. A finger that was typing, or the second tap of a double tap on "End call", hits nothing.
- **The same half second holds for a screen reader:** its activation cannot be told apart from a tap, so a button pressed that early does nothing. After half a second it works.
- After a report was sent for certain, its words are kept nowhere, in memory either.
- A second sending of the same words that fails after the first one has arrived is dropped quietly: the thanks stay, and "Try again" is not offered.

### Which "Close" empties words

| Button | Whose words | When |
|---|---|---|
| "Close" on an ended call or a ring | the person of that call | only if they were typed or shown in the form on that call's screen (at any time during that call, also if the form was shut again) |
| "Close" of the panel over a practice request's card, and Android's back button there | the person of that request | only if they were typed or shown in that panel |
| "Close" on a line of the box at the lower edge | the person of that line | only if the field still holds the words of that report |
| "Report" (open and shut), leaving a profile or chat | nobody's | never |
| (no button) a report was sent | the person reported | only if the field still holds the words that were sent |
| (no button) sign-out | everybody's | always |

One case errs on the safe side: words typed on an outgoing call before the server has given it an id are kept at "Close".

### Changes
- The call layer, which lies over every screen, closes the keyboard and notes when the screen came (`useCallArrival`). The rule that `Underneath` had for a call since S9c moved there.
- The place of a call's form is the call, no longer the step the call is in.
- The box keeps a number for an attempt on its way, to know that its equal has arrived; what it noted under a report's text goes when the report is sent, dropped or closed.
- The head of `safetyOutbox.ts` and `docs/client-sync.md` say the rule for older reports.

### Tests and faults
- The reproductions of the keyboard (96) and of the second sending (62) are the first commit and failed there.
- One test of S9c is replaced: it held the keyboard rule to the part under the call, which was not enough; the rule is now tested at the call layer.
- Faults put into the code on purpose, 48 (the reviewer's list and new ones; three of the list no longer match the code and have a new equivalent), each caught by a test.

### Results
- Type check and lint clean, `scripts/check.sh` passes.
- Full app run at the last head (`e68091c5`): 217 suites, 3183 passed, 10 todo, none failed. It prints once that a worker process did not exit by itself, as earlier runs of the app did.

### Limits
- Not tried on a phone: keyboard, taps and screen reader follow from the code and its tests.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
