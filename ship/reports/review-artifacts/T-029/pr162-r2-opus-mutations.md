# PR #162 (T-029 S5a) Opus round-2 delta review: mutation log, head 9319a46

Driver: `pr162-r2-opus-mut.py`. Edit `BACKEND` to point at a disposable copy of `projects/yaarian/services/backend` (with
`../../node_modules` resolvable), then run
`python3 -I pr162-r2-opus-mut.py <label> <file> <old> <new> <test>...`. The script replaces `old` (which must occur exactly once),
runs each test file alone with Vitest, and restores the file. All runs used the compose Postgres.

`P` below is the parked-report probe from `pr162-astra-token.py`:
``(await db.query(`SELECT 1 FROM pg_locks WHERE relation = 'reports'::regclass AND database = (SELECT oid FROM pg_database WHERE datname = current_database()) AND mode = 'RowExclusiveLock' AND granted`)).rowCount``.
It is truthy only while F's report INSERT is parked, so it changes only the H-104 parked mint, not the idle twin.

## Head (real worktree, single files)

pr162-astra-migration 1/1, pr162-opus-2321-backfill-concurrent 1/1, pr162-astra-scan 2/2, pr162-opus-2322-s011-gaps 3/3,
call-refs-reports 9/9, call-refs-migration 2/2, join-schedule 133/133, pr145-r2-astra-scan 10/10, pr145-r2-opus-scan 3/3.
call-refs-reports, pr162-astra-migration and pr162-opus-2321 each passed 3 more times in a row. The first 2321 run failed once
after 28.5 s and then passed 4/4. That run probably overlapped another reviewer's migrate on the shared compose DB, which
serializes on the global `pg_advisory_xact_lock(786195022)` while 2321 has a 10 s deadline. The cause is unconfirmed; it is not
a PR defect.

## Migration 022 (`migrations/022_call_refs.sql`)

| Mutant | Change | astra-migration (2301) | opus-2321 | call-refs-migration |
|---|---|---|---|---|
| M-del | `LOCK TABLE calls IN ACCESS EXCLUSIVE MODE;` deleted | KILLED: `{inserted:'40P01'}` | KILLED: `[]` vs `['call_inflight']` | 2/2 |
| M-share | weakened back to `IN SHARE MODE` | KILLED: `{inserted:'40P01'}` | 1/1 (expected: SHARE also fences the backfill) | 2/2 |

## H-104 token comparison (`src/rooms/routes.ts`, test `src/call-refs-reports.test.ts`)

| Mutant | Change (parked mint only) | Result |
|---|---|---|
| T1 | `canSubscribe: !P` (Astra's 2302 scenario) | KILLED (H-104) |
| T3 | `name: P ? claims.name + 'x' : claims.name` | KILLED (H-104) |
| T2-control | `token.ttl = P ? -1 : expiration` then throw | KILLED, which proves the parked branch runs during the H-104 mint |
| T2 | `token.ttl = P ? expiration - 45 : expiration` (15 s token vs the twin's 60 s) | **SURVIVED** 9/9 |
| T2b | `token.ttl = P ? nowSeconds + 5 : expiration` (5 s token) | **SURVIVED** 9/9 -> F-T-029-2302 still open |

`exp` is checked only against a window [sent - 1 s, received + 61 s] of the parked request. It is never compared with the
twin's `exp` relative to its own ingress, as oracle 107 (design section 4) and fix brief item 2 require. `nbf` (LiveKit sets
it to the signing time) is dropped without a relative check. Proposed fix: assert
`|(parked.exp - parkedSentAt) - (twin.exp - twinSentAt)| <= 2 s` and `nbf` inside [sent - 1 s, received + 1 s]. T2 and T2b
should then go red.

## S0-11 (`src/safety/routes.ts`, judged by `src/lock-sites.safety-s5a.test.ts` "the real sources pass")

| Mutant | Result |
|---|---|
| keys `[me, me]` | rejected |
| share `[target, me]` | accepted (correct: the helper orders the ids itself) |
| calls `FOR SHARE` / `FOR NO KEY UPDATE` after the share | rejected |
| raw `pg_advisory_xact_lock(1, 2)` | rejected |
| second `shareAccountRows` | rejected |
| keys `[me, friend]` | accepted, but it does not compile (no `friend` in scope); not a finding |
| `db.query("LOCK TABLE calls IN ROW SHARE MODE")` after the share | **accepted by every S0 rule** -> F-T-029-2361 (MINOR) |
