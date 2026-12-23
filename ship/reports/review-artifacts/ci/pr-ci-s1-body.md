## Summary (diff vs `origin/main` `8b8ba26e`)
Slice S1 of T-047 (D-317): run 4 backend test files at once on GitHub's 2-core private-repository runners instead of 1, without losing or weakening any test.

- Add `projects/yaarian/services/backend/vitest.config.ts`: sets `maxWorkers: 4` when `CI` is set (Vitest's default otherwise), and `testTimeout: 15_000` / `hookTimeout: 15_000`. Running Vitest from `projects/yaarian` without `--root services/backend` does not read this file (CI uses `npm run test:m1`, which runs each workspace's script inside its own directory).
- Raise the two `spawnSync` hang limits in `projects/yaarian/services/backend/src/app.test.ts` (lines 37, 48) from `2_500` ms to `10_000` ms. Both check only `stderr === "deploy_env_required\n"`, `stdout === ""`, and `status === 1`.
- Fix the `voip` push race in `projects/yaarian/services/backend/src/accept-marker.test.ts` (`scripted()` in `A4 privacy`, compared to `origin/main`):
  - One wait added directly after `ringing()` for this call's own `call.ringing` VoIP push, with `{ timeout: 1_600 }` (the server allows a push 1.5 s; the ring lives 2 s in these tests).
  - `voip.length = 0;` moved before `ringing()`.
  - Call IDs already present in `calls` before `ringing()` are filtered out of the `voip` snapshot (`voip.filter((push) => !earlier.has(push.payload.callId))`), so a late push from an earlier test cannot spoil it while any unexpected or duplicate push of this call (or any push without a `callId`) stays visible. `standard` and `logs` remain emptied after `ringing()`, as on `main`.
  - All existing assertions on `main` are kept word for word.
  - Orders closed: (1) late `deliverRing` after `accept()` commits, (2) early push before `voip.length = 0`, (3) delayed push from an earlier test's call landing in `first`'s snapshot.
- `vitest.config.ts` type check (F-T-047-4): left outside `services/backend/tsconfig.json` because `rootDir` is `"src"`, so adding `"vitest.config.ts"` to `include` fails TS6059 and needs more than one line.
- No `expect` assertion weakened, no `retry`, no `isolate: false`, no skipped or moved tests, nothing under `.github/**`, no package or lockfile changes.

## Review rounds and fix passes
- **Round 1 (`81af5c13`):** Opus FAIL — F-T-047-1 (MAJOR: polling after `accept()` fails when `accept()` commits before `deliverRing()` or when the push arrives before `voip.length = 0`), F-T-047-2/3/4 (MINOR), F-T-047-5 (pre-existing, deferred to push-sender task).
- **Fix pass 1 (`a46b520c`):** moved `voip.length = 0` before `ringing()`, polled right after `ringing()`, removed post-accept poll, updated PR body.
- **Round 2 (`a46b520c`):** Opus PASS (F-T-047-21–24 MINOR), Astra FAIL (F-T-047-41 MAJOR, F-T-047-42 MINOR) — both found that a late push of an earlier test's call can land in the first snapshot.
- **Fix pass 2 (final head):** record earlier `calls.id` before `ringing()`, filter only those from the `voip` snapshot, add `{ timeout: 1_600 }` to the ring poll, compare PR body against `origin/main`.

## Find first (tests relying only on the 5 s default timeout)
No backend test relies solely on Vitest's default 5 s timeout as its proof. Checked the 5 DB/lock/spawn files with no explicit timeout anywhere (`consent-ordering-migration.test.ts`, `pool-isolation.test.ts`, `webhook-startup.test.ts`, `lock-sites.test.ts`, `lock-sites.round2-astra.test.ts`) and timing-sensitive titles across the rest: they assert with explicit bounds (`s.observe()`, `Promise.race` with `sleep`, `expect.poll`/`vi.waitFor` with explicit timeouts, or `transactWithin`). Note that at least 42 `expect.poll` calls have no timeout of their own and use Vitest's 1 s default, which this change does not raise. `app.test.ts:214` already polls `/healthz` for up to 10 s (`100 × 100 ms`), which aligns with the 15 s default.

## Verification
All runs use `CI=1` (4 workers). Another agent was concurrently using the shared local Postgres during `run1`–`run3` (exhausting connections between `03:47:30` and `03:48:32`); `run3b` ran alone with no other long backend suite.

| Run | Command | Elapsed | Result | Max `pg_stat_activity` |
|---|---|---|---|---|
| Baseline (designer, `8b8ba26e`) | `taskset -c 0,1` (1 worker) | 1,151 s | 139 files, 1,512 passed, 10 skipped | — |
| run1 (`4bacd77b`) | `CI=1 taskset -c 0,1 npx vitest run` | 323 s | 1 failed (`accept-marker.test.ts:499`, `voip: []` vs 1 push — fixed), 1,511 passed, 10 skipped | 73 (avg 26.7, shared DB) |
| run2 (`4bacd77b`) | `CI=1 taskset -c 0,1 npx vitest run` | 336 s | 139 files, 1,512 passed, 0 failed, 10 skipped | 52 (avg 26.1, shared DB) |
| run3 (contaminated) | `CI=1 taskset -c 0 npx vitest run --sequence.shuffle.files --sequence.seed=20261223` | 302 s | 1,391 passed, 45 failed, 86 skipped (`sorry, too many clients already` from concurrent reviewer) | 106 (not our run alone) |
| **run3b (clean repeat)** | `CI=1 taskset -c 0 npx vitest run --sequence.shuffle.files --sequence.seed=20261223` | **340 s** | **139 files, 1,512 passed, 0 failed, 10 skipped** | **41 total (avg 21.3) / 35 `yaarian_t009_test` (avg 15.3)** |
| **run5 (`a46b520c`)** | `CI=1 taskset -c 0,1 npx vitest run` | **313.32 s** | **139 files, 1,512 passed, 0 failed, 10 skipped** | — |
| Astra late-push probe | Hold earlier call's `deliverRing` SELECT until after `ringing()` | 2.6 s → 2.3 s | **RED** before (`[ 'old', 'own' ]` vs `[ 'own' ]`) / **GREEN** after | — |
| Extra-push mutant | Append duplicate `call.ringing` push on second session accept | 1.82 s | **RED** (still caught) | — |
| Opus delay sweep | Delay `deliverRing` by 100 / 200 / 300 / 500 ms (`-t "A4 privacy"`) | 2.6–3.3 s | **GREEN** (3/3 each) | — |
| Early push case | 300 ms delay before `voip.length = 0` (`-t "A4 privacy"`) | 3.23 s | **GREEN** (3/3) | — |
| 10× stress (fix 2) | `CI=1 taskset -c 0 npx vitest run src/accept-marker.test.ts` (×10) | 72 s | **10/10 passed (0 failed)** | — |

- Test-name and status sets are identical between `run3b` and `run5` (**1,522 tests across 139 files, 0 diffs**).
- Note on `vitest list --json`: in Vitest 5.1.2 it reads files statically by default (returning 43 files / 275 tests). With `--staticParse=false` it loads them and returns all 1,512 runnable tests across 138 files (excluding the 10 skipped tests: 3 in `consent-s2a-locks.test.ts`, 7 in `webhook-stack.test.ts`), every one of which is present in `run3b`.
- Config resolution verified with `resolveConfig`: backend gets `maxWorkers: 4` under `CI=1` and `8` without `CI`; `packages/shared` and `projects/yaarian` root resolve `configFile: undefined` (default 8 workers, 5 s/10 s); `apps/mobile` uses Jest.
- `@yaarian/shared`: 5/5 files, 364/364 passed.
- `@yaarian/mobile`: 117/117 suites, 1,560 passed, 10 todo.
- `npm run typecheck`, `npm run lint`, and `bash scripts/check.sh`: passed.

## Caveats / Notes for later slices
- **Postgres beside the 2 cores:** locally, Postgres runs outside the `taskset` CPU limit. The real proof for GitHub's 2-core runners is **three green CI runs in a row** after checks resume (D-308 / D-315).
- **Note for Slice 3 (6 workers, F-T-047-23):** S3 must prove the actual worker count from a CI/test run (not only `resolveConfig`), and in `run3b` (alone, 4 workers, shuffled, 1 core) `pg_stat_activity` peaked at **41 total** (**35** on `yaarian_t009_test`, 0 poll errors) against `max_connections=100`.
- **503 observed once in `run4` (F-T-047-2):** `src/consent-notice.test.ts:94` (`P-deadlock guard`) returned one `503 {"error":"internal"}` out of 6 concurrent requests. The Postgres log shows `canceling statement due to lock timeout` for `SELECT pg_advisory_xact_lock_shared($1, $2)` at `09:05:54.748 UTC`: the 1 s lock limit on the pair key (`CONSENT_CAPS`, `consent/v3.ts:41`), not the 2 s total ingress budget. Load as its cause is plausible/likely but not shown (could not reproduce in 15 min on 1 core). Passed in `run1`, `run2`, `run3b`, `run5`, and 8/8 alone in 61.41 s. Not changed in S1.

## State before the merge
- Head 6923a63b: fresh Opus PASS and fresh Astra PASS (third review round; two fix passes, D-337). Open, all MINOR: F-T-047-61/83 (older: a warning about an earlier push that hung for 1.5 s can reach the compared logs), 81 (a slow push together with a slow WebSocket start can use up the 2 s ring), 82 (an extra push that wrongly names an earlier call is not seen; the server cannot send one today).
- run4 (the run with the one 503, F-T-047-2) was a full run at an earlier commit under load from other agents; run5 at a46b520c had no failure.
- Needed before the merge: three green runs on GitHub, because Postgres shares the two cores there (D-308).
