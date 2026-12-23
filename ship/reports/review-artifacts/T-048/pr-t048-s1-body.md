## T-048 S1+S2: a sign-in lasts a year, and the install id is stored only as a hash

CRITICAL area (`services/backend/src/auth/**`) and a migration. Design: T-048 sections 2 and 3.3; D-349, D-350, D-353.

### What changes
- Registration and renewal give 365 days (one constant; no `GREATEST`). Existing sign-ins get the year at their next renewal.
- Migration `029_account_lines.sql`: `install_hash` with backfill; `install_id` set to NULL, then `ANALYZE accounts` and `CHECK (install_id IS NULL)`; a `BEFORE INSERT` trigger for a rolled-back server; a partial unique index; `line_id`, `closed_at`, status `closed` and its check; `sessions_by_account`.
- Registration sends only the hash to Postgres. `Account["status"]` gains `closed`.
- README: the year and what it costs, the hash, the limiter key, one `VACUUM accounts` after the upgrade, and the copies a human must delete before S3 is switched on.

A second registration from the same phone still gets the ordinary 409. No new contract, route or package. Nothing uses `line_id`, `closed_at` or `closed` yet.

### What gets worse with a year
- A copied session token keeps working for up to a year without being used (before: 30 days). The same holds after a sign-out the server did not hear of.
- A phone given away without a reset opens the account for the next person, and once the app renews at every start, each start gives it another year.
- The app on `main` does not renew yet (T-033 S3), so until then the year runs from registration, not from the last use.

### Review fixes (F-T-048-31 to 35)
- 31: the first version emptied `install_id` with a column rewrite. That is not MVCC-safe: a running old server answered 401 to a valid sign-in, and the app then gives up the account. The rewrite is gone. A test runs the old server's block route beside the migration (401 before the fix, 204 after). Rule for later migrations: no rewrite of a table that `snapshot()` reads.
- 32: the database refuses a plain id by `UPDATE` or by an insert with triggers off; the old server's `INSERT` still passes through the trigger.
- 33, 34: README lines about server logs after a rollback, and about what a year costs.
- 35: a test reads the three index definitions.

### Changed existing tests
- `session-routes.test.ts`: 30 days to 365 in two assertions and one title.
- `consent-migration.test.ts`: `install_id` is null now; the expected `install_hash` values are written out.

### Limits
- The data files keep the old ids after the upgrade, also after `VACUUM accounts`, which only marks the space as free; so do the write-ahead log and copies of the files. That is why the first database with real people is created after 029 (D-358). The README still says otherwise; S3a corrects it.
- The limiter's Redis key is the same SHA-256 as `install_hash`, for 60 seconds. The hash alone must never authorize closing an account.

### Tests
- After the review fixes: auth, migration, scan and `backend.test.ts` files, 460 passed (29 files); `npm run typecheck`, `npm run lint` and `bash scripts/check.sh` pass.
- The full backend suite ran once, before the review fixes (at `e5df0744`): 1520 passed, 10 skipped. It was not run again.
- The new guards were each broken on purpose (rewrite put back, no `ANALYZE`, no `CHECK`, a full hash index, a missing index, no trigger); each turned the tests red.

🤖 Generated with [Claude Code](https://claude.com/claude-code)


## Before the merge (orchestrator)
- Head 47455062: fresh Opus PASS (two rounds, one pass). Astra: see the ledger.
- Correction (F-T-048-71, measured): one `VACUUM accounts` does not take the old ids out of the database files; it only marks the space as free. SQL no longer shows them; reading them takes the files or a superuser. Only `VACUUM FULL accounts` empties the table and its indexes, not the statistics. So the first database with real people is created after 029 and never holds a plain id (D-358). README and the comment in 029 are corrected in S3a.
- F-T-048-72: when the new check refuses a row, Postgres writes the plain id into its log (only when an old dump is restored with triggers off, or by an UPDATE by hand).
