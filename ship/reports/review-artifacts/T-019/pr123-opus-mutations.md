# PR #123 (T-019 slice 1f) round 1, Opus second reviewer: test runs and mutations at 0c763b6

Run from projects/yaarian/services/backend after `npm ci --ignore-scripts` and `npm run build:shared`, one file set at a time.

Baseline:
- `npx vitest run src/sweep.test.ts`: 10 passed, none skipped (including the D-037 real-LiveKit test).
- `npx vitest run src/join-removal.test.ts src/join-retention.test.ts src/stale-room.test.ts src/pr110-opus-r10-probe.test.ts --no-file-parallelism`: 60 passed (the retryInbox -> decideOrFailClosed refactor).

Mutations of src/rooms/sweep.ts (each restored with Edit; `git status` clean afterwards):

| Id | Mutation | Result |
|---|---|---|
| M1 | participant row id `swp_<roomSid>_<participantSid>` + `ON CONFLICT DO NOTHING` (the design's original key) | killed: "F-T-019-7 removes a participant who became ineligible between passes" |
| M2 | pending-removal dedup disabled | killed: "F-T-019-7 does not queue a second removal while one is pending" |
| M3 | dedup on any pending row (check or remove) instead of `work = 'remove'` only | SURVIVED (F-T-019-2004 a) |
| M4 | `media.rooms([])` failure read as an empty listing | killed: "treats a failed listing as unknown" |
| M5 | cursor never saved | killed: cursor/wrap test |
| M6 | the per-room `room_started` decision skipped | killed: 4 tests, including the D-037 real-LiveKit test |
| M7 | duplicate-name filter removed | SURVIVED (F-T-019-2004 b; a nit) |

Reproductions: pr123-opus-2002-2003.test.ts (both FAIL at 0c763b6 when pasted into src/sweep.test.ts:
2002 "expected [] to deeply equal [ 'cp_…' ]", 2003 "expected [ 'cp_…' ] to deeply equal []").
