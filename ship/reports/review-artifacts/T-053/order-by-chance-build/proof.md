| File | Forced case (not committed) | Before repair | After repair |
|---|---|---|---|
| staff/truth.test.ts | new report row older than all others | fails (forced-before.log) | passes (forced-after.log) |
| bio-opener.test.ts | second report 1 ms before the first | fails | passes |
| safety/erase/f7-story.test.ts | second message 1 ms before the first | fails (cases 1, 2, 9) | passes |

Unforced: final.log 33/33; typecheck.log and eslint.log clean.
