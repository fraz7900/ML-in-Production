# Restack rehearsal, 2026-12-23 (local branch `rehearsal/2026-12-23` from `50b8f35e`; nothing pushed)

## Slices

| Slice | Merged as | Conflicts | Checks |
|---|---|---|---|
| T-047 S1 `6923a63b`, S2 `097613cf`, S3 `3dd5dbea` | 3 merges | none | group 1 green: typecheck, lint, 7 files 113 tests |
| #197 `d5ca893a`, #205 `0e6d2018`, S3c `2dbed28d`, #206 `aa65f224`, S4a `6c88caa0`, S4b `b006ea5a`, S4b2 `b2f60d12` | 7 merges | none | group 2 green: typecheck, lint, 13 backend files 413 tests, mobile 273 tests |
| S4e `5c6cf724`, S4c `ec2fb1fe`, S4d `19377682`, `caa0299e` | 4 merges | C1 (S4d) | (in group 2) |
| S5a `dfe0e94d` (`b04c2728` already in), S5b `c0be3fae`, S5c1 `c7c03b5d`, S5d `28ba52a5` | 4 merges | C2 (S5a), C3 (S5c1) | group 3 green: typecheck, lint, 20 backend files 486 tests, all 15 lock-scan files 330 tests, mobile 19 tests |
| #200 `825d2610`, S3b `9ff34574`, S3c `0b0bbcef`, S3d `9449668d`, S3e `ef354c3e`, S3f `988083c7` | 6 merges | C4 (S3d), C5 (S3e) | group 4 green: typecheck, lint, mobile 84 suites 1367 tests (10 todo; `--changedSince` widened to about the whole mobile suite, 6 s) |
| T-048 S1+S2 `47455062`, S3a `4dbb3157`, S3b `fa1db22e`, S4 `bba7ef9c`, S4b `ad974aec`, S6 `d1b13879`, S7 `0ad6e3e7` | 7 merges | C6 (S3b), C7 (S4b), C8 (S7) | group 5 green: typecheck, lint, 9 backend files 177 tests, lock scans 394 tests, 1 shared file 4 tests |
| #201 `3e6ac79e`, #203 `15400159`, S4.3c `e334d459`, #204 `75fe23e8`, S4.4a `7c92fdad`, S4.6 `f49fdbd0` | 6 merges | none | group 6 green: typecheck (also `scripts/tsconfig.json`), lint, 5 script test files 98 tests, mobile 160 tests |


Merge commits, in order: T-047 `12b04aea 153f5bf9 06fd7484`; T-041 first part `d837b9aa 8ff696d1 72473139 662a6dee
e40596e9 9f0af88a 161c5719 ac4be7fc a970e360 200a7df1 2e68b772`; S5 `f5d8029d dc9a13ca 36151e32 a784310e`; T-033
`6317df99 59bcd7f6 850e4b6c 65bf4354 445f2d5f 51d3849c`; T-048 `647c2153 394aacdf 88a92ae2 dace72af 9973ef42 8c897b8a
3058fce7`; T-039 `f5e489c5 478a4553 11270d6f 584c759c f133e6d1 935a706c` (37 merges, each in the slice order above).

## Conflicts
- **C1** `services/backend/src/logging.ts`, merging S4d `19377682` over S4b/S4b2. Both add log codes: S4b `join_refused`,
  `attendance_unwritten` and switches to `CallRefusalReason`; S4d adds four `call_occupancy_*` codes and still names
  `CallIneligibleReason`. Kept the union with `CallRefusalReason` (a superset of the old one). Sure: high.
- **C2** `app.ts` and `logging.ts`, merging S5a. S5a was built on the OLD S4d `34f9a1d9` (not an ancestor of the new one).
  `app.ts`: S5a still has the occupancy loop's variables and `preClose` hook below `registerEvents`' area (old place);
  new S4d has them above `registerEvents` (F-T-041-862, 1082). Dropped the old block; S5a's ring sweep is kept.
  `logging.ts`: S5a lacks `attendance_unwritten` only because it predates S4c. Kept the union. Sure: high.
- **C3** `app.ts` and `logging.ts`, merging S5c1. Both S4d and S5c1 add a `preClose` hook above `registerEvents`. Kept
  both, S4d's first. Each only calls its loop's `close()` and keeps the promise, so both loops are stopped before
  `delivery.ts`'s `preClose` (`revocations.close()`) can wait; `onClose` awaits both. Left the two flags `closing` and
  `closeRequested` as they are. `logging.ts`: union plus `call_must_end_failed`. Sure: high.
- **C4** `apps/mobile/docs/call-lifecycle.md`, S3d over S4e. MEANING differs: S4e says every 403 reads "The call ended."
  and a 401 destroys the scope; S3d says eligible refusals (incl. `not_accepted`) are terminal and only OUR server's 401
  destroys the scope. Kept S4e's 403 sentence (it matches merged `tokenProvider.ts`) and S3d's 401 sentence. Sure: high.
- **C5** `SignedInApp.tsx` and `ui/CallLayer.tsx`, S3e over S5d (both changed the same screen).
  S5d: fixed `key="calls"`, kept peer name, early `return null` when no call is shown, own `blockFailure` state.
  S3e: notice box (`notices`), failed Block kept in the safety outbox, returns `notices` when no call is shown.
  Solved: key AND `notices`; S3e's outbox replaces `blockFailure`; kept name from S5d; S5d's early `return null` dropped,
  or the notice box would vanish with no call on screen. **Judgement call:** `peerHandle` (safety panel and outbox text)
  now comes from the kept name, so a failed Block still names the person after the friend list dropped them. No test pins
  this. Sure: high for the layout, medium for the name. 168 call-screen tests pass.
- **C6** `lock-sites.ts` + `lock-sites.pstatic-s5d2.test.ts`, S3b over S3a. **S3b and all later T-048 slices are built on an
  OLD S3a**: they lack `71da24b0`, `4dbb3157` (F-T-048-141, 142) and `401f5410`. S3a's scan is stricter (any letter case,
  shared-mode replacement key, every other two-int key, list of unseen forms); S3b's only catches two passed values. Kept
  S3a's, with its four extra test cases; S3b's cases pass under it. Sure: high.
- **C7** `lock-sites.ts`, S4b over S3a: same cause. S4b also adds `lockAccountForStatus` to the helpers allowed a two-int
  key; its key is written `(0, lock_seq)`, so it needs no exemption. Kept S3a's (stricter). Scan: 0 violations. Sure: high.
- **C8** `services/backend/README.md`, S7 over S4/S6: two unrelated new passages at one spot. Kept both, S7's paragraph
  before "Install ids". Sure: high.

## Silent contradictions (worst first; git reported none of these; all read from code, none reproduced)
1. **T-048 line block vs T-041 practice calls.** A block placed on a phone's OLD closed account holds against the new one
   only as a line rule (discovery, profile, friend request). `rooms/eligibility.ts` and `calls/must-end.ts` look only at the
   `blocks` table between caller and callee, so it neither refuses nor ends a practice call. No route creates one yet and the
   kind is off. **For T-041 S6**, with the S6 rule "no requests to a signed-out account". Do not switch on before.
2. **Closing an account vs pending talk requests.** A block ends them (`safety/routes.ts`); closing (`auth/replace.ts`, T-048
   S3b) ends friend requests only. No talk request can exist yet. **For T-041 S6** (or T-048 S3b).
3. **Maintenance pool of 3.** The `app.ts` comment (S5a) counts the pass 1, ring sweep 1, notice jobs 2 = 4. S4d's occupancy
   loop and S5c1's must-end loop use the same pool too, so up to 6 can want it (plus join checks, room sweep). A wait over
   2.5 s fails the pass and delays an end. Not measured under load. **For S5c1** (comment, and decide the size).
4. **`4ac1c91e` sits on S5b's branch but belongs to S5a**: `dfe0e94d` alone has the old `e2e-consent-call.ts` line 225.
5. **T-048 README is out of date** after S5: "A ringing or running call is not ended until T-041 S5; a friend who accepts
   gets 409 `suspended`". Now `must-end.ts` ends it, and accept answers 409 `not_accepted`. **For T-048 S3b** (or later).
Checked, no problem: migrations 026-030 (no duplicate number; `migrate()` applies every missing file by name, so 029 before
027 would still work); `closed` is treated as not active in accept, token and ring, and as a hang-up in must-end; both new
loops stop in `preClose` before `delivery.ts`'s hook (ring sweep and older timers stop in `onClose`, as before); all log
codes of S4b-S5c1 are in the one allow list.

## Waiting small points: where each would go (not repaired)
| Findings | File | Slice |
|---|---|---|
| F-T-048-241, 242, 261 | `lock-sites.ts` | S3a (the only owner of the scan; do it before rebasing S3b and later) |
| F-T-048-244 | `packages/shared/src/auth.ts` comment | T-048 contract slice (orchestrator only, critical path) |
| F-T-048-322, 323, 324 | `db.ts`, README, `lost-connection.test.ts` | S7 |
| F-T-048-361, 363, 364 | README, `shown.test.ts` | S6 |
| F-T-041-961, 962 | `attendance.test.ts`, `docs/join-check.md` | S4c |

## What a real restack must repair, by slice
- **S5a:** rebase onto the new S4d (`caa0299e`), drop its old loop-stop block (C2), take `4ac1c91e`.
- **S5c1:** keep both `preClose` hooks, S4d's first (C3).
- **T-033 S3d:** merge the two doc sentences (C4). **S3e:** rebase onto S5d and apply C5, including the notice box.
- **T-048 S3b, S4, S4b, S6:** rebase onto the S3a tip `4dbb3157`; its scan wins (C6, C7).
- **T-048 S7:** README placement (C8).

## Recommended order and pull requests (the planned order works; no other order looked clearly better)
1. T-047 S1, S2, S3 (no conflicts).
2. #197, #205, S3c, #206, S4a, S4b, S4b2, S4e, S4c, S4d (both commits, with C1).
3. S5a (with C2 and `4ac1c91e`), S5b, S5c1 (C3), S5d.
4. #200, S3b, S3c, S3d (C4), S3e (C5), S3f. These need S5d first, or C5 moves into S5d.
5. T-048 S1+S2, S3a, then S3b (needs #197 too), S4, S4b, S6, S7.
6. #201, #203, S4.3c, #204, S4.4a, S4.6 (no conflicts).
One PR per slice, merged in this order. Green was checked at group ends only, not after each slice.

## Notes for running tests
- Backend tests must run with `services/backend` as the working directory. `vitest --root services/backend` from
  `projects/yaarian` breaks the startup tests (`pr139-r2/r3`): they spawn `src/index.ts` relative to the cwd.
  Same on each slice alone (not a conflict between slices).

## Migrations seen
026 and 027 (T-041), 028 (T-041 S4a), 029 and 030 (T-048). Numbers do not collide. No package.json or lockfile changes.
