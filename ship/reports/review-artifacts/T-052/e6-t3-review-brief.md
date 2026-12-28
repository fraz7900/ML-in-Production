# Review of T-052 E6 part 2, slice T3: a LiveKit room whose call has been erased (round 1)

You are a fresh reviewer; you did not write this. CRITICAL slice (`rooms/**`): one Opus and one Astra review at the same head.

- **Head under review:** the full id is in my go. Branch `agent/T-052-t3-room-without-call`. The branch contains slice T1 (ended
  friendships answer 404), which has its own reviews. **Your diff is T3 alone:** `git diff <T1 head> <T3 head>`; both ids are in my go.
  Six files, 357 added lines, 273 of them one new test file.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md`
Part D, `docs/review-protocol.md`; under `ship/reports/review-artifacts/T-052/`: `e6-t3-brief.md` (what was asked, eight rules),
`e6-design.md` section 5 "A room whose call is gone (360)", `e6-t3-build/pull-request.md` (what the builder says; do not believe it, check
it). In `ship/decisions.md`: D-001, D-004, D-154, D-188, D-422.

**What it does.** Later slices will delete old friend calls. `call_refs` keeps the bare id for ever. A room or a stored event of such a
call was ignored until now; from now on the join is removed and the room closed. Nothing is erased by this slice, and `ERASING=all` stays
refused.

**Decided already (not a finding by itself)**
- An inbox row for `room_started` stays pending until a probe shows that LiveKit has no such room. It never ends by a clock (D-001).
- Confirmed removals go first in a pass, nine of the ten places at most; one place is kept for a check that is due.
- The one-line changes in `lock-sites.rooms-s4.test.ts` and in the fixture of `join-schedule.test.ts` were approved by the orchestrator.
  Check that both still catch what they caught before.

**Look hardest at**
1. **A live call must never lose its room.** Closing goes by name. Find any order in which a room of a call that is live, being created or
   being accepted is taken for an erased one: a commit between two reads, a replica of the server, a call id whose `calls` row is not
   visible yet while `call_refs` is, a rollback, a prefix or a different spelling of the room name.
2. **One statement.** The call and its reference come from one snapshot, in the webhook and in the sweep. Is that also true for the second
   classification, after the call went away during the decision?
3. **Fail closed.** No path answers "allowed" or "ignored" for an erased call. LiveKit does not answer, answers late, refuses, or keeps the
   room: what is stored, and who takes it up again? Also after a restart, and with two servers at once.
4. **No lock while LiveKit is asked.** Neither the inbox row, nor a pair key, nor a call row is held over a request to LiveKit.
5. **The order of the queue.** This is a change for calls that exist today, not only for erased ones. Can a check for a live call, or the
   removal of a blocked person, now wait longer than on the base? The builder names 45 s of LiveKit time, 112.5 s with all default budgets
   and 607.5 s at the largest setting for a check behind nine failing removals. Are the numbers right, what is the same figure on the
   base, and would it be better to run the reserved check first? Say which you would choose, with a reason; it is a finding only if
   something got worse or a rule is broken.
6. **The unknown name** stays untouched in both scopes, and a name that occurs twice is left alone.
7. **Logs:** no room name, call id or person in a new line.
8. **The tests:** is each of them red for the right reason without the repair? Is the double of LiveKit true to the real one where it
   matters (a room that is gone, a room that is made again by a join)?

**Faults:** plant at least four of your own, one at a time, each with a proof that it was loaded (`--no-fsModuleCache`; a red shows an
AssertionError and a count of tests). Do not repeat the seven in the pull request text.

**Checks:** `src/rooms/**`, `src/join-schedule.test.ts`, `src/calls/**`, webhook and sweep tests, `src/lock-sites*.test.ts`, typecheck,
lint. The orchestrator runs the whole server suite. At most 2 workers; other work runs on this machine at the same time. Never the same
file twice at once on one database. Start, stop or change no container; if a test needs the LiveKit container and cannot reach it, say
"not run".

**Findings, rules of work, read-back and form of the report:** as in `e6-s1-review-brief.md` beside this file, from "**Findings:**" to the
end. New ids start at **F-T-052-1130** (Opus) and **F-T-052-1150** (Astra). First the read-back in five lines, then stop and wait for my go.
