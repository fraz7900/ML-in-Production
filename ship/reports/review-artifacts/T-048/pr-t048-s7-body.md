## Summary
Handles PostgreSQL `error` events on active (in-use) pooled connections and discards connections that PostgreSQL reports as fatally closing, so a database restart or fail-over fails only the affected request instead of crashing the server via `uncaughtException` or handing a dying connection to a waiting request.

- **`projects/yaarian/services/backend/src/db.ts`:** Adds `isConnectionLost(error)` for PostgreSQL fatal connection SQLSTATEs (`57P01`, `57P02`, `57P03`, and class `08`). Socket errors without a SQLSTATE already set `_queryable = false` in `pg` (`client.js:420`), which `pg-pool._release` (`index.js:392`) discards on its own without forcing a discard. In `transact()`, `query()` checks `isQueryExpiry(error)` first (releasing immediately as before) and then `isConnectionLost(error)` (recording `discard` for `finally` so there is never a double release). `snapshot()` applies the same `isConnectionLost` check alongside its existing `ROLLBACK`-failure discard. Ordinary statement and `COMMIT` errors (e.g. `23505`, `55P03`, `57014`) keep existing behavior untouched.
- **`projects/yaarian/services/backend/src/budget.ts`:** `transactWithin()` applies `isConnectionLost(error)` in `BEGIN`, `query()`, and `COMMIT` (in addition to its existing non-SQLSTATE and timeout discards).
- **`projects/yaarian/services/backend/src/app.ts`:** Attaches a guarded per-client `error` listener on both `connect` and `acquire` (covering pre-warmed injected pools as well as fresh server pools), listens on `pool.on("error")` and `pool.on("release")` (for `isConnectionLost` errors such as `57P01` during `pool.query`), and deduplicates by client (`WeakSet<object>`) so one lost connection logs one fixed `{"error":"internal"}` line without host, statement, or user details. The log line says `internal` for a lost connection as for every other database error, so the operator cannot tell them apart by it. A person whose request was cut off sees the app's ordinary error and can try again.
- **`projects/yaarian/services/backend/src/index.ts` and `src/auth/revocations.ts`:** Unchanged.
- **`projects/yaarian/services/backend/README.md`:** Documents database restart and fail-over behavior, including that a failed attempt to open a new connection while PostgreSQL is unreachable rejects its caller without emitting that line.

## Non-pool connection check
There are no `new Client` instantiations in production backend code (`src/` excluding tests). All server database connections go through the pools configured in `app.ts`. (`seed.ts` uses a standalone `Pool` for CLI seeding; `test-db.ts` and `pair-lock-harness.ts` are test helpers.)

## Tests
- `projects/yaarian/services/backend/src/lost-connection.test.ts` (6 tests):
  1. Real `src/index.ts` process (isolated schema, unique `application_name`) survives `pg_terminate_backend` of an in-use connection inside `transact()` (`POST /v1/session/renew`), returns 500/503, serves an uninvolved concurrent `GET /v1/me/profile` normally, answers the next request with 200, and leaks no DB details.
  2. Pre-warmed injected pool gets an `error` listener on checkout; terminating a checked-out connection between statements (held until its `error` event fires) logs exactly one `{"error":"internal"}` line and discards the connection; terminating an active `pool.query` with `57P01` logs exactly one line; terminating an idle connection logs exactly one line; `Revocations` still invokes its own error handler and closes subscriptions.
  3. One-slot foreground pool with a deferred constraint trigger sleeping in `COMMIT`: terminating the sleeping `COMMIT` returns `500` to the first request and `201` to the queued request on a fresh PID.
  4. Six-slot production foreground pool with five registrations held on a lock in `COMMIT`, one sleeping in `COMMIT`, and one queued: terminating the sleeping `COMMIT` returns `500` to the first request, `201` to the queued request, and `201` to all five held requests.
  5. Unit checks for `isConnectionLost` (`57P01-03`, class `08` true; `ECONNRESET`, no-code, `23505`, `55P03`, `57014`, `40P01` false).
  6. Unit checks that `transact` and `transactWithin` discard on `57P01`, preserve ordinary `COMMIT` SQLSTATE (`23505`) without forcing discard, and never double-release on `Query read timeout`.

## Checks
- `npm run typecheck && npm run lint`: passed
- `bash scripts/check.sh`: passed
- `src/join-schedule.test.ts` (`--maxWorkers=1`): `133 passed (133)`
- `src/lost-connection.test.ts` (`--maxWorkers=1`): `6 passed (6)`
- `src/r13-caps.test.ts` (`--maxWorkers=1`): `6 passed (6)` (after keeping zero-arg `client.release()` when `discard` is unset)
- Full backend suite, run 1 (before zero-arg `client.release()` fix, `--maxWorkers=3 --testTimeout=15000 --hookTimeout=15000`, `442.11s`): `1 failed | 138 passed | 1 skipped (140)` files, `1 failed | 1517 passed | 10 skipped (1528)` tests. The single failure was `src/r13-caps.test.ts:45` (`expect(release).toHaveBeenCalledWith()` received `[undefined]`).
- Full backend suite, run 2 (at pushed head `0ad6e3e7`, `--maxWorkers=3 --testTimeout=15000 --hookTimeout=15000`, `471.58s`): `139 passed | 1 skipped (140)` files, `1518 passed | 10 skipped (1528)` tests.
- `queued.mjs` / `production-pools.mjs`: `{ statuses: [500, 201], queuedGotDyingClient: false, retry: 409, retryFresh: true }` and `{ statuses: [500, 201], others: [201, 201, 201, 201, 201] }`.
