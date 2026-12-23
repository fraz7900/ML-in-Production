## T-048 S1+S2: a sign-in lasts a year, and the install id is stored only as a hash

CRITICAL area (`services/backend/src/auth/**`) and a migration. Design: T-048 sections 2 and 3.3; D-349, D-350, D-353.

### What changes
- Registration and renewal give 365 days (one constant; no `GREATEST`). Existing sign-ins get the year at their next renewal.
- Migration `029_account_lines.sql`: `install_hash` with backfill; `install_id` emptied by a column rewrite; a `BEFORE INSERT` trigger for a rolled-back server; a partial unique index; `line_id`, `closed_at`, status `closed` and its check; `sessions_by_account`.
- Registration sends only the hash to Postgres. `Account["status"]` gains `closed`.
- README: the year, the hash, the limiter key, and the copies a human must delete before S3 is switched on.

Nothing else changes for users: a second registration from the same phone still gets the ordinary 409. No new contract, route or package. Nothing uses `line_id`, `closed_at` or `closed` yet.

### One step beyond design 3.3
`ALTER TABLE accounts ALTER COLUMN install_id TYPE uuid USING NULL::uuid` instead of `UPDATE ... SET install_id = NULL`. After a plain UPDATE the planner statistics still held every old id until the next `ANALYZE`. The lock test shows the rewrite adds no lock on another table.

### Changed existing tests
- `session-routes.test.ts`: 30 days to 365 in two assertions and one title.
- `consent-migration.test.ts`: `install_id` is null now; the expected `install_hash` values are written out.

### Limits
- The write-ahead log and copies of the database files can still hold old ids (README).
- Postgres does not make a table rewrite MVCC-safe: a `REPEATABLE READ` transaction opened before the rewrite can see `accounts` as empty. It matters only if an old server is still serving while 029 runs; stop it first. Not reproduced here.
- The limiter's Redis key is the same SHA-256 as `install_hash`, for 60 seconds. The hash alone must never authorize closing an account.

### Tests
- Full backend suite: 1520 passed, 10 skipped (139 files passed; `webhook-stack.test.ts` is skipped without `YAARIAN_WEBHOOK_STACK`).
- `npm run typecheck`, `npm run lint` and `bash scripts/check.sh` pass.
- The new tests were checked against 12 deliberate breakages of the migration and the route; each turned at least one test red.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
