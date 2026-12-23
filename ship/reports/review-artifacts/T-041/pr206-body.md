## Summary
T-041 S3b (D-292, D-299): `calls/` learns the kind of a call (`friend` vs `practice`). Stacked on PR #205 (`agent/T-041-s3a-one-live-call`).

**Head `aa65f224`.** Both fresh reviews passed at `3849048e`; this head adds their MINOR points (below). It contains the final #205 (`0e6d2018`, which contains the final #197) by a normal merge, `eb63e976`. `origin/main` in this branch is still `28fb2867` (merged at `992a232c`, needed for `@yaarian/shared`'s `TalkCallView`), so the diff against the base branch also includes those `origin/main` commits.

**Draft** until #197 and #205 merge.

## Since the last head (`14000067`)
1. `eb63e976`: merge of `0e6d2018`. One conflict, in `lock-sites.ts`: #205 limited the "known S3b UPDATE missing" check to scanned files; S3b removes that whole list, so the list stays removed. Everything else of #205 is kept, including its new subset test.
2. `ca2f4091`, `82479820`: red tests for scanner rule S0-12 (14 failed at `ca2f4091`; `82479820` adds one more case).
3. `3849048e`: the fix, in the test-only scanner `lock-sites.ts`.

| Finding | Fix |
|---|---|
| F-T-041-601, 622 (a `WHERE` before the `UPDATE` hid it) | Each `UPDATE calls` is read from where it starts up to the next one, for both its `SET` and its `WHERE` check |
| F-T-041-602 (false alarm on `CASE WHEN state = ...`) | `state` must be an assignment target (after `SET` or a comma) |
| F-T-041-621 (`--` swallowed the following lines) | S0-12 removes SQL comments before the lines are joined; the other rules read SQL as before |

Two limits are added to the scanner's list: a `WHERE` inside a subquery of the `SET` part before `state =`, and a comment mark inside an SQL string value.

The practice fixture needed no new ids: its request and call ids come from `newOpaqueId`, and no #197 shape was changed.

## Review minors, after the two PASS reviews (`d8624df9` red tests, `aa65f224` fix)

| Finding | Change |
|---|---|
| F-T-041-641, 662 | A practice row without `planned_end_at` has no view: GET and `end` answer 404 `not_found`, not 500; a stored `end` stays stored |
| F-T-041-642, 663 | Tests only: a real `open` row and a row without a planned end, through `readCall` and through a real maintenance pass, ahead of a later due call; the report clean-up (a later step) still runs |
| F-T-041-644, 664 | Tests only: friend replies compared byte for byte with the stored row at ring, accept, end and expiry, and stored rows compared whole; after an end by block both people are free |
| F-T-041-661 | S0-12 reads `\t`, `\r` and a continued line inside a literal as white space or a joined line |
| F-T-041-643 | S0-12b judges an `UPDATE` only up to the bracket that closes the CTE around it (this replaces the "up to the next one" bound above, which it covers) |
| F-T-041-645 | The stored row's `end_kind` type also allows `legacy`; the causes `finishCall` accepts are unchanged |

Red at `d8624df9`: 641, two 661 forms, both 643 forms (runtime) and 645 (typecheck). The `\r` form of 661 already passed. The 642 and 644 tests pass on the unchanged code, so they were checked with mutants: **10/10 killed** (`ELSE` and `COALESCE` removed in `readCall` and in the sweep, the view guard, friend expiry, swapped friend view fields, and each of the three scanner changes).

`seedPracticeCall` takes a new optional `kind` (`practice` by default, or `open`). One more limit is listed in the scanner: white space written as another escape (`\x09`, `\u0009`).

## Size
- Review minors (`git diff --stat 3849048e..aa65f224`): 5 files, 168 insertions, 27 deletions, mostly tests.
- S3b up to `14000067` (`git diff --stat 992a232c..14000067`): 8 files, 511 insertions, 66 deletions. The orchestrator approved keeping it as one PR.
- Scanner fix and tests (`git diff --stat eb63e976..3849048e`): 2 files, 79 insertions, 15 deletions.

## Changes
- `services/backend/src/calls/routes.ts`:
  - `CallRow` as a discriminated union (`FriendCallRow | PracticeCallRow`).
  - `lockCall` reads `friendships` only for `friend` calls and keeps `LockedCall.friendship: FriendRow` so `rooms/` compiles without any edit.
  - `callView` / `callReply` support `TalkCallView`; `language` is read with one plain query on `pool` from `talk_requests` (outside any lock; friend path has zero extra queries).
  - `readCall` and `reconcileAcceptedCalls` use `CASE` on `kind` (`practice` uses `COALESCE(planned_end_at, '-infinity'::timestamptz)`, `ELSE '-infinity'::timestamptz`; `friend` branch is unchanged).
  - `callDeadline` never throws: `practice` = `planned_end_at`; `open`, unknown kind, or missing time = `0`.
  - `finishCall(..., cause: CallEndKind = "lost")` sets `ended_at = GREATEST(clock_timestamp(), created_at, COALESCE(accepted_at, created_at))` and `end_kind` for non-friend calls; friend rows keep both `NULL`.
  - `expireCall` passes `"time_up"` only when a real `planned_end_at` was set and has passed; otherwise `"lost"`.
  - Old state predicate added to all three remaining S3b `UPDATE`s (`finishCall`, `expireCall`, `POST /v1/calls/:callId/actions`); updating 0 rows in `finishCall` or `expireCall` throws.
  - Action guard: non-`friend` calls accept only `end` (others 409 `conflict`).
  - `deliverRing`: guard at top returns early for non-`friend` calls. **`deliverRing` is exported only for the `calls-kind.test.ts` test.**
- `services/backend/src/calls/accept-session.ts`: `withMarker` accepts `Call | TalkCallView` and parses with the schema of the kind (same D-112 rule).
- `services/backend/src/calls/terminal.ts`: one-line guard returning 409 `conflict` for non-`friend` non-`end` actions on terminal calls (matching the live path).
- `services/backend/src/lock-sites.ts`: removed the now-empty `KNOWN_S3B` list, `seenS3b`, and missing-entry check; the four scanner points above.
- `services/backend/src/test-practice-call.ts`: shared test fixture for an accepted practice call with its `talk_requests` row (usable from `rooms/` tests in S4).
- `services/backend/src/calls-kind.test.ts`: red-first tests for all S3b requirements.

## Existing tests changed (2)
1. `services/backend/src/lock-sites.one-live-call.test.ts`: replaced the obsolete "disappearing known S3b UPDATE (the list must stay exact)" test with "rejects dropping state predicate from finishCall UPDATE", because `KNOWN_S3B` is removed in S3b. This pass adds tests to the same file and drops the S3b-list wording from its header comment.
2. `services/backend/src/join-schedule.test.ts`: added `kind: "friend"` to its synthetic `call` mock row, which predated migration 026's `calls.kind NOT NULL DEFAULT 'friend'` column.

## Verification at `aa65f224`
- `npm run typecheck`, `npm run lint`: PASS.
- `calls-kind`, `lock-sites*`, `pr145*`, `pr159*`, `pr162*`, `one-live-call`, `backend.test.ts`: 39 files, 499 tests, PASS.
- `bash scripts/check.sh`: PASS (83 passed, 1 skipped: optional `gpu` group not installed).
- Not re-run on this head (last run at `3849048e`, PASS): `talk-schema`, `join-*`, `sweep*`, `cleanup-*`, `accept-marker`, `rooms-s4*`, `stale-room`. Not run on either: `calls-warmup-consumer`, `consent-s5b-*`, `room-generation`, the full `npm run test:m1`. The 15 S3b mutants were last run at `14000067`.

## Note on migration 027 (#205's file, not touched)
Its comment cites `src/calls/routes.ts:453` for `newOpaqueId("call")`; with S3b that line is 526.

## Disclosures
- `dcg` blocks, none bypassed with `allow-once`:
  - Earlier pass: `692023` (`rm -rf` in heredoc), `950218` (dynamic redirect in heredoc); the mutant runner was rewritten in Python without either.
  - This pass: `426367` (`redirect-truncate-dynamic-path`) on a `python3 -I - <<'EOF'` script whose only effect was editing `lock-sites.ts` in this worktree; the same edits were made with the Edit tool (D-162).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
