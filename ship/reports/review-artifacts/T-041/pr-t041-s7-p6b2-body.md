## T-041 S7 P6b2: the asker's name, and my own practice state

`agent/T-041-s7-p6b2-own-state` @ `8a84d012` (one later fix to the name read is in P6b3, `e99b8268`)

**For users:** nothing yet.

**Changes:** new `askerNames.ts` (read once, 1.5 s at most, else "Someone"; the card waits for it) and `ownState.ts` (the latest read counts; read again after a create or accept refused with `practice_off` or `email_not_confirmed`). The snapshot has `name`.

**Tests and faults:** `practiceOwnAndName.test.ts`; 13 deliberate faults, all red.

**Limits:** `requestsOn` is dropped until the contract of S6e1 is in the app.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
