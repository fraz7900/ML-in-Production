## Summary
Slice S1 of T-047 (D-317): run 4 backend test files at once on GitHub's 2-core private-repository runners instead of 1, without losing or weakening any test.

- Add `projects/yaarian/services/backend/vitest.config.ts`: sets `maxWorkers: 4` when `CI` is set (Vitest's default otherwise), and `testTimeout: 15_000` / `hookTimeout: 15_000`. Note: running Vitest from `projects/yaarian` without `--root services/backend` does not read this file (CI uses `npm run test:m1`, which runs each workspace's script inside its own directory).
- Raise the two `spawnSync` hang limits in `projects/yaarian/services/backend/src/app.test.ts` (lines 37, 48) from `2_500` ms to `10_000` ms. Both check only `stderr === "deploy_env_required\n"`, `stdout === ""`, and `status === 1`.
- Fix the pre-existing `voip` push race in `projects/yaarian/services/backend/src/accept-marker.test.ts` (F-T-041-205, 1 line added): wait for this call's own `call.ringing` entry in `voip` with `expect.poll(...)` right after the `call.accepted` poll. The comparison assertion at line 499 is unchanged.
- No `expect` lines changed, no `retry`, no `isolate: false`, no skipped or moved tests, nothing under `.github/**`, no package or lockfile changes.

## Find first (tests relying only on the 5 s default timeout)
No backend test relies solely on Vitest's default 5 s timeout as its proof. Checked the 5 DB/lock/spawn files with no explicit timeout anywhere (`consent-ordering-migration.test.ts`, `pool-isolation.test.ts`, `webhook-startup.test.ts`, `lock-sites.test.ts`, `lock-sites.round2-astra.test.ts`) and timing-sensitive titles across the rest: they assert with explicit bounds (`s.observe()`, `Promise.race` with `sleep`, `expect.poll`/`vi.waitFor` with explicit timeouts, or `transactWithin`). `app.test.ts:214` already polls `/healthz` for up to 10 s (`100 × 100 ms`), which aligns with the 15 s default.

## Verification
Runs `run1`–`run3b` at `4bacd77b`; `20x`, `run4`, and race proof at `81af5c13`. All use `CI=1` (4 workers). Another agent (S3c reviewer) was concurrently using the shared local Postgres during `run1`–`run3` (exhausting connections between `03:47:30` and `03:48:32`); `run3b` ran alone with no other long backend suite.

| Run | Command | Elapsed | Result | Max `pg_stat_activity` |
|---|---|---|---|---|
| Baseline (designer, `8b8ba26e`) | `taskset -c 0,1` (1 worker) | 1,151 s | 139 files, 1,512 passed, 10 skipped | — |
| run1 (`4bacd77b`) | `CI=1 taskset -c 0,1 npx vitest run` | 323 s | 1 failed (`accept-marker.test.ts:499`, `voip: []` vs 1 push — fixed in `81af5c13`), 1,511 passed, 10 skipped | 73 (avg 26.7, shared DB) |
| run2 (`4bacd77b`) | `CI=1 taskset -c 0,1 npx vitest run` | 336 s | 139 files, 1,512 passed, 0 failed, 10 skipped | 52 (avg 26.1, shared DB) |
| run3 (contaminated) | `CI=1 taskset -c 0 npx vitest run --sequence.shuffle.files --sequence.seed=20261223` | 302 s | 1,391 passed, 45 failed, 86 skipped (`sorry, too many clients already` from concurrent reviewer) | 106 (not our run alone) |
| **run3b (clean repeat)** | `CI=1 taskset -c 0 npx vitest run --sequence.shuffle.files --sequence.seed=20261223` | **340 s** | **139 files, 1,512 passed, 0 failed, 10 skipped** | **41 total (avg 21.3) / 35 `yaarian_t009_test` (avg 15.3)** |
| Race proof (`accept-marker.test.ts`) | Delay first `call.ringing` VoIP push by 300 ms | 1.4 s / 1.6 s | **RED** before (`voip: []` vs 2 `call.ringing`, 626 ms) / **GREEN** after (872 ms) | — |
| 20× stress (`81af5c13`) | `CI=1 taskset -c 0 npx vitest run src/accept-marker.test.ts src/calls-keyed-create.test.ts` (×20) | 193 s | **20/20 passed (0 failed)** | — |
| run4 (`81af5c13`) | `CI=1 taskset -c 0,1 npx vitest run` | 300 s | 1,511 passed, 1 failed (`consent-notice.test.ts:94`, `503 {"error":"internal"}` under load), 10 skipped; `accept-marker.test.ts` 23/23 passed | — |
| `consent-notice.test.ts` alone | `CI=1 npx vitest run src/consent-notice.test.ts` | 61.41 s | 8/8 passed | — |

- Test-name sets are identical across `run1`, `run2`, and `run3b` (1,522 tests across 139 files).
- Other tests scanned for the same unpolled-push race (await event, then read `voip`/`standard` without polling): **none found**. `backend.test.ts` lines 532, 607, 632, 657, 1712 and `consent-s5b-guards.test.ts:141` already poll; absence checks (`backend.test.ts:634, 652, 1843, 1870`) expect no push.
- `git diff` changes no test assertions (only the two `spawnSync` `timeout` values in `app.test.ts` and one `expect.poll` wait in `accept-marker.test.ts`).
- Note on `vitest list --json`: in Vitest 5.1.2 it skips `describe.skipIf(...)` suites even when `YAARIAN_DB_TESTS=1` (returned 43 files / 275 tests), so equality was verified across the full JSON reports and against the designer's baseline totals (139 files, 1,512 passed, 10 skipped).
- Config resolution verified with `resolveConfig`: backend gets `maxWorkers: 4` under `CI=1` and `8` without `CI`; `packages/shared` and `projects/yaarian` root resolve `configFile: undefined` (default 8 workers, 5 s/10 s); `apps/mobile` uses Jest.
- `@yaarian/shared`: 5/5 files, 364/364 passed.
- `@yaarian/mobile`: 117/117 suites, 1,560 passed, 10 todo.
- `npm run typecheck`, `npm run lint`, and `bash scripts/check.sh`: passed.

## Caveats / Not verified here
- **Postgres beside the 2 cores:** locally, Postgres runs outside the `taskset` CPU limit. The real proof for GitHub's 2-core runners is **three green CI runs in a row** after checks resume (D-308 / D-315).
- **Connection peak for Slice 3 (6 workers):** in `run3b` (alone, 4 workers, shuffled, 1 core), `pg_stat_activity` peaked at **41 total** (**35** on `yaarian_t009_test`, 0 poll errors) against `max_connections=100`, leaving substantial headroom for Slice 3.
- **Load-sensitive 503 observed once in `run4`:** `src/consent-notice.test.ts:94` (`P-deadlock guard`) returned one `503 {"error":"internal"}` out of 6 concurrent requests under load (`run4`), passed in `run1`, `run2`, and `run3b`, and passed 8/8 alone in 61.41 s. Not changed in S1.
