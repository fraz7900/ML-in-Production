## T-041 S6a1a: the facts about two people, and what the server makes of them

Stacked on S6a0 (`0efef14e`).

### For users
Nothing yet. No route, lock or write. Practice calls stay switched off. Profiles and discovery behave as before.

### What changes
- **`talk/facts.ts`:** one statement reads its time and every fact; the row is parsed strictly, so a missing column is an error and never a good value.
- **One table of facts** (hidden or not, good value); a new fact does not compile without its line. A server fact must be hidden.
- **The decision:** sign-in, the key (repeat or `conflict`), the asker's own reasons, then two questions to the contract's rule. What the asker can see decides `not_available`; all facts decide `held` or `shown`.
- **`db.ts` `visibleProfileSql`:** the profile's visibility rule, moved out of `profiles.ts` and used by profile, discovery and `otherReachable`.
- **Settings:** `TALK_REQUESTS_PER_DAY` 20, `TALK_REQUESTS_PER_PERSON_PER_DAY` 2, `TALK_OPEN_FOR_RECIPIENT` 5.
- `email-confirmed-at.test.ts` lists the one new read.

### Choices to check (log words only; no answer changes)
- A block by the asker's old, closed account counts as `blocked` in either direction, as `lineBlockedSql` does; the contract's comment names one direction.
- The log code of a refusal is the rule's first reason over all facts, which can be a hidden one.
- A person who does not exist is logged as `not_reachable`.
- An open request (own, or the other's visible one) is logged as `over_limit`; a missing own language has no log code.

### Tests
`talk/facts.test.ts`: all pairs of facts over the table; each row of design section 3 that a create decides, with real rows; each visible reason again with hidden ones added; the three limits (line counted, the asked person's line not); the key; own reasons in order; each column of the statement left out.

### Results
- 704 tests of the touched and neighbouring files pass (talk, lock scans, profile visibility, config, accounts).
- `npm run typecheck`, `npm run lint`, `bash scripts/check.sh`: pass. `npm run test:e2e`: 8 of 8.
- 32 deliberate faults, each turned a test red.
- Full backend suite on `3a834cb9`: 169 files passed, 1 skipped; 2174 tests passed, 10 skipped, 0 failed (552 s).

### Limits
- The existing fragments for "shown" and "connected" use `statement_timestamp()`; everything new uses the statement's own `t.now`.
- Request lifetime, events, locks and the insert come with S6a1b and S6a1c.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
