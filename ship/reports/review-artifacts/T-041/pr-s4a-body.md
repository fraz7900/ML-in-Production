# feat(yaarian): T-041 S4a, a place for the email confirmation time (migration 028)

Stacked on #205 (`agent/T-041-s3a-one-live-call`, `ee4a9900`), which holds migration 027. Design: T-041 S4, section 2 "Email (a)" and section 8 "S4a". Decisions: D-252, D-299, D-320.

## What changes
- `migrations/028_email_confirmed_at.sql`: `accounts.email_confirmed_at timestamptz`, nullable, no default, no backfill. A time, never an address.
- No other production code. Nothing reads or writes the column; practice calls (S4b) refuse while it is NULL for either person.

`readAccounts` (`db.ts`) does `SELECT * FROM accounts`, so the value reaches server memory. No reply, event, push or log line passes a whole row on; the privacy journey checks that.

## Tests
- `email-confirmed-at.test.ts`: upgrade from 027 (old accounts and one registered through the API stay NULL, column type and no default); no non-test file under `src/` names the column (allow list empty), with planted writers that the scan finds.
- `account-created-at-privacy.test.ts`, extended to both columns: friend request, chat, call settings, consent, call, room token claims, report and block. No reply, event, push or log line has either time, or the email column's name.

## Test plan
- [x] Red first: column and migration missing
- [x] The two files: 4 passed, 5 runs in a row
- [x] `npm run typecheck`, `npm run lint`, `bash scripts/check.sh`
- [ ] Full backend suite: not run (test database in use); CI or the orchestrator
- [x] Broken copies, each fails: `DEFAULT now()` (upgrade test); `NOT NULL` (upgrade, journey); planted writer (scan, upgrade); column added to the friendships reply (journey, scan); its time added past the strict parse (journey, scan)

## Not covered by the journey
The `/v3` consent routes (off by default), the `/v2` consent routes, `friend.request.accepted`, `consent.mutual` and `call.missed` pushes are not asserted to occur.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
