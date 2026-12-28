# T-052 slice T3, small repair before its Astra review

The first Opus review of T3 is a PASS with five MINOR (record T-052.94). Astra's seat is not free yet, so we repair all five now and T3 gets
both reviews at the new head. About 120 added lines, two thirds of them tests; past 170 stop and tell me the cut.

- **Start:** `git switch agent/T-052-t3-room-without-call`, head must be `9cfd47da6d2f7d2a0bad24d2fef1f6889c165b66` (if the branch is taken
  by another worktree: tell me). Same branch, new commits, push with `git push origin agent/T-052-t3-room-without-call` (never `-u`).
- **Read:** `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` Part C and D; in `ship/reports/review-artifacts/T-052/` of the main
  checkout `/home/fraz79/projects/paseo-trial-repo` (read only): `e6-t3-brief.md` (the eight rules hold), `e6-t3-r1-opus/result.json` (the five
  findings) and `erased.probe.ts` beside it (P3, P3b, P7, P8, P9, P10, P11), `e6-t3-build/pull-request.md`; the work rules in section "Both"
  of `e6-s1-t1-brief.md`.

## What to do (designed by the orchestrator; if one of them does not work, stop and say why)

1. **F-T-052-1130, the order of a pass** (`retryInbox` in `rooms/join-check.ts`). Ten rows as before, in this order:
   1. one due check;
   2. up to seven due removals;
   3. two more due checks;
   4. what is left, by `retry_at`.
   Among checks `participant_joined` goes before `room_started`, then `retry_at`. So a check never waits behind failing removals, a
   removal waits for one check at most, and an old erased room never takes the place of a join. A comment of two or three lines says why.
   The older test "despite 50 slow rows" may get the new expected order (approved, that only); what it holds must stay: the removal is
   made in the first pass.
2. **F-T-052-1131, a join to an erased call's room** (`decideErasedCall`). As today the participant is removed; in the same transaction also
   store a `room_started` check for that room, so that the room is closed by the path that exists. Event id made from the room's SID, so
   that several joins of one room give one row; a conflict does nothing. See how `queueFreshCheck` writes its row. Nothing is asked of
   LiveKit under a lock.
3. **F-T-052-1132, two swept removals of one participant** (`removalAlreadyPending`). When the call is gone there is no call lock, so do not
   look for another one: keep the row (`return false`). Two rows for one participant do no harm, both end when the participant is gone. No
   new lock.
4. **F-T-052-1133, the operator's text.** Backend README, at `room_cleanup_stuck`: one query on pending `livekit_inbox` rows that shows an
   erased room that stays (which columns, without anything the README does not show elsewhere), and one sentence what to do then.
   `docs/join-check.md`: one dated note that `call_refs` is in scope now, at the places the finding names (71, 182, 218); do not rewrite old text.
5. **F-T-052-1134, tests.** Take P3 and P3b over (LiveKit refuses the removal of an erased call's participant; the row stays a pending
   removal). The doubled name of the sweep test gets a fixed place, so that the fault is seen in both scopes on every run.

**First the failing tests** (one commit): 1130 (12 refusing removals and 20 due joins: the first join is decided first, and three per pass;
five older `room_started` do not go before a join; a removal is tried in the first pass although 50 slow checks are due), 1131 (two people
inside, one join event: afterwards the room is gone and nothing is pending), 1132 (P9: at least one pending row is left). 1134's tests are
green before the repair; prove them by the planted faults `swept-404`, `no-mark` and `sweep-twice` (ten runs for the last one).

**Do not touch:** `packages/shared`, migrations, anything outside `rooms/`, its tests, the README and `docs/join-check.md`. No live call may
lose its room: rules 1 to 8 of `e6-t3-brief.md` win over this page.

**Checks:** as in `e6-t3-review-brief.md` ("Checks"), typecheck, lint, the planted faults of the pull request's text again only where your
change touches them. The orchestrator runs the whole suite. Renew the pull request's text (whole T3) as `pr.md` in your scratch.

**First** a read-back in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know), then stop and
wait for my go. **Finish with:** head, a line per finding, the fault table, the commands with results, size, what you did not check.
