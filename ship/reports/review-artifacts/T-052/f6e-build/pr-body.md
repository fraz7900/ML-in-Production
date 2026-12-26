# F6e: two exact repairs after F6d (T-052 E6)

Branch: `agent/T-052-f6e-two-points` from `2250a4c2df6d8f6726d46b54df65d4dc79ce2e03`.

## Changes
- **578 (`src/db.ts`)**: replaced the pre-`COMMIT` `SET LOCAL statement_timeout` block with `SET CONSTRAINTS ALL IMMEDIATE` executed through the capped `query()` of `transact` when `transactionTimeoutMs` is set. If remaining time is exhausted, `query()` fails, or a late answer arrives during commit check, `ROLLBACK` runs before `COMMIT` (never sending `COMMIT`), the client is released exactly once, and the original error reaches the caller. Zero extra statements without `transactionTimeoutMs`. One comment line notes that the final write of `COMMIT` itself cannot be limited by the server.
- **780 (`src/safety/erase/loop.ts`)**: replaced `${ended}::text` with `to_char((${ended}) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')` in one shared expression for both queries.
- **Tests (`src/safety/erase/f6e.test.ts`, `src/safety/erase/f6d.test.ts`)**: red-first commit `132f4b0c` proves 578 (existing row lock + `pg_blocking_pids`, freed before 1,350 ms with old value preserved) and 780 (`SQL, MDY / Asia/Shanghai` and `Postgres, DMY / Asia/Kolkata`, page of 2, 5 failing pairs + healthy 6th), plus 782, 753 (first list), and 570 (exact line equality). Replaced only the first part of the 578 test in `f6d.test.ts` (781).

## Planted Faults (`--no-fsModuleCache`, proven loaded via mark file)

| Fault | File | Loaded (mark) | Test result | Message |
|---|---|---|---|---|
| SET CONSTRAINTS ALL IMMEDIATE left out | src/db.ts | YES | RED | FAIL  src/safety/erase/f6e.test.ts > F6e: deferred constraints before COMMIT, UTC mark, and guards > 578: frees an exist |
| SET CONSTRAINTS ALL IMMEDIATE also without option | src/db.ts | YES | RED | `f6d.test.ts`: `578: runs SET CONSTRAINTS` (re-run after asserting no `SET CONSTRAINTS` without option) |
| SET CONSTRAINTS ALL IMMEDIATE without server limit | src/db.ts | YES | RED | FAIL  src/safety/erase/f6e.test.ts > F6e: deferred constraints before COMMIT, UTC mark, and guards > 578: frees an exist |
| no ROLLBACK after SET CONSTRAINTS failure | src/db.ts | YES | RED | FAIL  src/safety/erase/f6d.test.ts > F6d: mark, COMMIT timeout, check/dry-run due filter, and CLI setting > 578: release |
| mark uses ::text again | src/safety/erase/loop.ts | YES | RED | FAIL  src/safety/erase/f6e.test.ts > F6e: deferred constraints before COMMIT, UTC mark, and guards > 780: visits a healt |
| mark cuts off microseconds | src/safety/erase/loop.ts | YES | RED | FAIL  src/safety/erase/f6e.test.ts > F6e: deferred constraints before COMMIT, UTC mark, and guards > 780: visits a healt |
| mark omits trailing Z | src/safety/erase/loop.ts | YES | RED | FAIL  src/safety/erase/f6e.test.ts > F6e: deferred constraints before COMMIT, UTC mark, and guards > 780: visits a healt |
| 753: age test missing in first list only | src/safety/erase/loop.ts | YES | RED | FAIL  src/safety/erase/f6e.test.ts > F6e: deferred constraints before COMMIT, UTC mark, and guards > 753: fresh unmarked |
| 570: <= against line in last UPDATE only | src/safety/erase/chat-step.ts | YES | RED | FAIL  src/safety/erase/f6e.test.ts > F6e: deferred constraints before COMMIT, UTC mark, and guards > 570: empty chat end |
| 782: no ROLLBACK after late answer | src/db.ts | YES | RED | FAIL  src/safety/erase/f6e.test.ts > F6e: deferred constraints before COMMIT, UTC mark, and guards > 782: late answer to |
