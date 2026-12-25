## T-041 S6e2: one person is shown at most 30 practice requests a day

### What this brings for users
Nobody is flooded with cards. After 30 shown requests in 24 hours, further ones to the same person are stored but never shown to them, and the asker cannot tell it from no answer. Practice calls are still switched off. The number 30 is an assumption.

### What changes
- The create's one statement of facts also counts what the person asked was shown, under their talk key, so the number is exact. Only shown requests count, with every ending, whoever asked; by their account, not by their line.
- `TALK_SHOWN_PER_RECIPIENT_PER_DAY`, 1 to 1000, default 30, with a line in the README.
- Migration 034: an index on `(recipient, created_at)`.
- The deletion of old requests (S6f) does not change the number: it deletes 24 hours after the end, and nothing that was made within 24 hours has ended longer ago.
- Includes the merge of `10470d80` (the yes).
- One commit of its own for the open points of the S6e1 reviews: the step before a rollback past 032 in the README (F-T-041-2241), a test that a replacing account starts with the switch on (2242), and the orchestrator's text in the `PracticeSettings` comment (2237, 2238).

### Tests
`talk/shown-a-day.test.ts`, 10 cases: the 30th shown and the 31st held with every ending; held ones and ones made more than 24 hours ago do not count; friends count and are held too; by account, not line; the asker's own numbers unchanged; two askers for the last place (seen in `pg_locks`); config bounds; the index. One case each in `facts.test.ts` and `reads.test.ts` (the asker's twin). 18 deliberate faults each turn a test red.

### Results
Full backend suite, run when no other run was on: 180 files passed, 1 skipped; 2514 tests passed, 10 skipped. A run before it had one failure in `talk/block-closing.test.ts` (a create was no longer waiting when the test looked; that case took 2.8 s there and 0.16 s alone, and a create gives up after 2 s). The file passed alone. `scripts/check.sh` passed (83 passed, 1 skipped); `npm run test:e2e` passed; typecheck and lint clean.

### Limits
- A new account starts at zero: the count is not over the line, on purpose (design section 5).
- Somebody who asks from several accounts can use up a person's 30, after which friends' practice requests are held too until the 24 hours pass. Friends' calls still ring.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
