## T-041 S6a2: reading talk requests, and my own practice state

Stacked on S6a1b (`d93201ce`).

### For users
Nothing yet. No screen calls these routes, and practice calls stay switched off.

### What changes
- **`GET /v1/talk-requests`**: `{ items }`, oldest first: my open requests and those shown to me, and an accepted one while its call runs. No list of past ones.
- **`GET /v1/talk-requests/:id`**: in any state for the two people; one and the same 404 for a stranger, an unknown id and the person asked by a held one.
- **`GET /v1/me/practice`**: `ready`, `practice_off` or `email_not_confirmed`, by the same function as the create (`ownBar` in `talk/facts.ts`).
- All three: `cache-control: private, no-store`, 401 as elsewhere, no write and no lock. They are in `talk/reads.ts`; `talk/routes.ts` is unchanged.

### Tests (`talk/reads.test.ts`)
- What the asker reads about an unanswered shown request and about one held for each hidden reason is the same, before and after its end.
- A held request in every stored state never reaches the person asked, also when that person asks back.
- Every stored state as both people read it; list contents and order; accepted with a running and with an ended call; a request whose time is over and that nothing has ended reads `pending`; 401; own state, also without a saved profile.
- Deliberate faults, each turned a test red: held visible to the person asked; held hidden from the asker; list dropping a run-out request; list keeping an ended call; list without accepted; anybody reading by id; newest first; email judged before the bar; a saved profile demanded for `ready`; no `no-store`.

### Results
At `5234068e`: the full backend suite, 172 files passed and 1 skipped (2276 tests passed, 10 skipped); talk tests and lock scans 569 passed; typecheck, lint, `scripts/check.sh` and `npm run test:e2e` passed.

### Limits
- Closing an account does not yet end its open requests (S6b2). Until then the other person, if the request was shown to them, reads `pending` until somebody stores an end.
- A request whose time is over reads `pending` until its end is stored; the sweep that does that comes with S6b1.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
