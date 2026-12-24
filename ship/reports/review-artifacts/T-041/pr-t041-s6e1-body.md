## T-041 S6e1: my own switch "practice requests"

### What this brings for users
Somebody who does not want to be asked for practice calls can switch requests off. New requests, from friends too, are then never shown to them, and the asker cannot tell it from no answer. Friends' calls still ring. A request already shown stays open and can still be answered. Practice calls are still switched off, and no screen uses the switch yet.

### What changes
- Migration 032: `accounts.practice_requests`, on by default.
- Migration 033: a partial index for the deletion of old requests (F-T-041-2128). A file of its own, so that its lock is never held together with the lock on `accounts`.
- `PUT /v1/me/practice`; `GET` also says `requestsOn`. 30 changes a minute (`talkSettings`). Allowed while practice is off or the person is barred. No event: other devices see it at their next `GET`.
- The create reads the switch in its one statement of facts, after its waits. The accept does not read it.
- Tests of the S6f review: the 24 hours count from the end (F-T-041-2126), and the configured hours reach the deletion (F-T-041-2127).
- Includes the merge of the S6f head `cad928ee`. The contract change is its own commit before it.

### Tests
`talk/settings.test.ts`, 8 cases, and one case each in `facts.test.ts`, `reads.test.ts` (the asker's twin) and `routes.test.ts` (the switch changes while a create waits). 16 deliberate faults for the switch and 3 for the S6f points; all turned a test red but one, marking the new fact visible to the asker, which changes nothing at run time and which the type check refuses.

### Results
Full backend suite, run again when no other run was on: 178 files passed, 1 skipped; 2442 tests passed, 10 skipped. A first run, under a load of about 60 from another run, had one time-out in `lock-sites.talk.test.ts`; alone and at low load that file passes. Typecheck and lint clean; `scripts/check.sh` passed (83 passed, 1 skipped); `npm run test:e2e` passed.

### Limits
- Somebody who had turned requests off can be asked again after a new account, as with receiving calls.
- An older server runs on the new schema but ignores the switch and shows requests to people who turned them off. Switch practice calls off before a rollback.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
