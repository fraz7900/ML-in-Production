## Summary
Handles PostgreSQL `error` events on active (in-use) pooled connections so a database restart or fail-over fails only the affected request instead of crashing the server via `uncaughtException`.

- Attaches a per-connection `error` listener via `pool.on("connect", ...)` alongside `pool.on("error", ...)` in `projects/yaarian/services/backend/src/app.ts` for all pools (`foreground`, `maintenance`, `delivery`, `preAuth`, or injected `options.pool`/`options.pools`).
- Deduplicates the same error object with a `WeakSet<object>` so an idle connection loss emits one `{"error":"internal"}` line instead of two (no host, statement, user, or other details). The log line says `internal` for a lost connection as for every other database error, so the operator cannot tell them apart by it. A person whose request was cut off sees the app's ordinary error and can try again.
- Leaves `index.ts` `uncaughtException` / `unhandledRejection` unchanged so real errors still terminate the process.
- Leaves `auth/revocations.ts` unchanged; its own `error` handler still clears its `LISTEN` client and closes subscriptions.
- Documents database restart / fail-over behavior in `projects/yaarian/services/backend/README.md`.

## Non-pool connection check
There are no `new Client` instantiations in production backend code (`src/` excluding tests). All server database connections go through the pools configured in `app.ts`. (`seed.ts` uses a standalone `Pool` for CLI seeding; `test-db.ts` and `pair-lock-harness.ts` are test helpers.)

## Tests
- `projects/yaarian/services/backend/src/lost-connection.test.ts`:
  1. Spawns the real `src/index.ts` with an isolated schema and unique `application_name`, blocks `POST /v1/session/renew` inside `transact()` on a row lock, runs an uninvolved concurrent `GET /v1/me/profile` (200), terminates only the waiting backend connection with `pg_terminate_backend`, and verifies the server stays alive (reproduced exit code 1 / `{"error":"runtime_failed"}` before the fix), the interrupted request returns 500 or 503, the next request succeeds, and output contains no DB details.
  2. Verifies that a terminated in-use connection is discarded (next query uses a new `pg_backend_pid()`), logs exactly one `{"error":"internal"}` line for an in-use loss and one for an idle loss, and keeps `Revocations` closing subscriptions when its `LISTEN` connection is terminated.

## Checks
- `npm run typecheck && npm run lint`: passed
- `npx vitest run src/lost-connection.test.ts --maxWorkers=1`: 2 passed
- `npx vitest run src/app.test.ts --maxWorkers=1`: 12 passed
- `bash scripts/check.sh`: passed (69 passed in `scripts/test_restack_verify.py`, 83 passed / 1 skipped, 100.00% coverage)
- Full backend suite, run 1 (`--maxWorkers=4 --testTimeout=15000 --hookTimeout=15000`, `415.55s`): `1 failed | 138 passed | 1 skipped (140)` files, `1 failed | 1513 passed | 10 skipped (1524)` tests. The single failure was `src/join-check.test.ts` > `join check decision` > `postcommit cleanup cannot hold up a committed denial indefinitely` (line 77: expected `work: 'remove'`, received `work: 'check'`). That test gives the join check only 800 ms for a decision that includes pauses of 350 ms and 200 ms, so it is sensitive to heavy CPU load.
- `src/join-check.test.ts` run 5 times sequentially on its own (`--maxWorkers=1 --testTimeout=15000 --hookTimeout=15000`): all 5 passed (`42 passed (42)` each: `15.12s`, `14.88s`, `14.64s`, `14.69s`, `14.79s`).
- Full backend suite, run 2 (`--maxWorkers=3 --testTimeout=15000 --hookTimeout=15000`, `405.22s`): `139 passed | 1 skipped (140)` files, `1514 passed | 10 skipped (1524)` tests.
