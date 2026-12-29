test: the erasing job against the model, fixed cases and a seeded random run (T-052 S7, 3 of 3)

`safety/erase/s7-model.test.ts` (280 lines). Tests only, no product code. Needs slices 1 and 2.

What it runs
- A seeded run per seed (one by default; `S7_SEED=7` by hand, `S7_SEEDS=20` for many). Everybody saves a profile and one chat opens with a question; two people are kept for the clock case. Fixed cases first, then random acts, the clock back 25 h and ahead 23 h and 25 h with `go-on --yes`, and every boundary the model knows. A failure prints the seed, the step and the last ten acts.
- An account beside an invitation code still in its time is finished; beside one that ended over 25 hours ago it is not (F-T-052-906, 940).
- A call of an ended pair that is still live 60 h on is late, whatever stands in the room tables.

Result
- Green. The late live call was red on an older base (F-T-052-1820, found here by the model on its own) and is green with its repair.

Planted faults (each proven loaded, then taken back; none is committed). 1 to 12 ran before the model took the rule for invitation codes, 13 after it; 3 and 7 ran again after `erase_late` became strict for accounts, 14 is the newest.

| Fault | Red by |
| --- | --- |
| 1 a chat erased one hour early | `gone too early or must stay: messages` |
| 2 the bare friendship row deleted while neither profile is erased | `gone too early or must stay: friendships` |
| 3 `erased_at` set without the count of what is left | `forbidden: accounts.erased_at`, still held: friendships, calls |
| 4 the handle replaced | `forbidden: accounts.handle` |
| 5 a block row deleted | `gone too early or must stay: blocks` |
| 6 consent rows of a living pair deleted | `gone too early or must stay: consents` |
| 7 the requests step skipped | `erase_late: said, or not said` |
| 8 a message route that does not look for the end | `something new between two after their end` |
| 9 `used` lowered | `forbidden: accounts.used` |
| 10 the four facts of a reported call lost | `forbidden: reports.call_at` |
| 11 a wrong write outside a transaction | `forbidden: accounts.handle` |
| 12 a wrong write put right before the round ends | `forbidden: accounts.handle` |
| 13 old invitation codes left out of the count | `forbidden: accounts.erased_at`, still held: invitations |
| 14 the request step deletes without raising `used` | `a request went and used was not raised` |

All are AssertionErrors. For fault 2, removing only the step's condition stayed green, because the queue lists only friendships of erased profiles; both guards were removed.

Not here: the two-worlds test (a block against a deletion); it is in its own slice, with its own faults.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
