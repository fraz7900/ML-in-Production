# T-053 S1b: a suspended person can read until when and why

**CRITICAL** (`auth/**`). Branch `agent/T-053-s1b-account-status`, from the contract commit `b30d7248` (S1a and the contract). Nothing here suspends anybody (D-491).

## Open points of S1a (`defc4b1e`)
- **F-T-053-76:** the second look has one second of its own. On the v3 consent routes, and after a long wait, it now answers 403 or 401 instead of always 503. A v3 reply that ends in a 401 can come up to one second after its held time; that look runs only for the person's own sign-in.
- **F-T-053-77:** `auth/barred-routes.test.ts` takes every route from the server itself and asks each with the key of a suspended and of a banned person. A route without a sign-in has to be named there.
- **F-T-053-78:** the 401 scan takes every line of code that holds the number, so `reply.code(401)`, a named constant and a table are found too.
- F-T-053-79 is for the app's half.

## S1b (`30dc09c6`)
- **Migration 035:** `accounts.suspended_until` and `accounts.status_reason` with one check: five words; neither with `active` or `closed`; no end with `banned`; no endless time; both may be empty. The check is `NOT VALID`, so adding it reads no row; every existing row has both empty. New writes are checked.
- **`GET /v1/account/status`:** the three shapes of the contract, open to a suspended or banned account, `no-store`, 30 a minute for each account. A row without a reason answers `rules`. A closed account gets 401.
- README: the columns, that a time ends nothing until S3 has its loop, that lifting by hand must clear both, and the rollback line.

## Tests
- `auth/account-status.test.ts` (new) and the route test, red first. 15 deliberate faults, each red.
- typecheck, lint, `check.sh`, `test:e2e` pass. Full backend suite, run once with no other: 185 files passed, 1 skipped; 2669 tests passed, 10 skipped.

## Limits
- A status read on an account that was just lifted answers `{"status":"active"}`.
- An operator who writes a time with no status change, or lifts without clearing the two columns, gets an error from the database. That is the constraint doing its work.

## Size
About 250 changed lines, of which about 45 are product code. No change in `packages/shared` beyond the contract commit, none in the app.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
