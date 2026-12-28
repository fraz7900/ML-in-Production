# T-052 E6 part 2, slice S5: the call step (friend calls by 50)

Read first: `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` parts C and D, then `e6-design.md` (revision 3a) sections 2, 3, 5 and 6 in `/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/` (it is not in your worktree). Work rules: section "Both" of `e6-s1-t1-brief.md` there, unchanged, except base and trailer below. The sister step that is already built is the pattern: `git show fada9b4e725cb9d490c8f169477f31b415619ee1:projects/yaarian/services/backend/src/safety/erase/consent-step.ts` and its test beside it.

**Base:** three reviewed heads, joined by you: `git switch -c agent/T-052-s5-call-step 24f89a4afa24eb4d56bc6faf30f04ff5bf4f09c6` (T3, rooms without a call; contains T1), then `git merge 65dbf8e250c9d0dd399e260ff8566c3259f2557a` (T2, old calls unknown), then `git merge 4a271561ee249080401f25be70235ce1a3e04e5a` (S2a, the call facts in a report; contains S1, the map). I tried each pair: no conflict. If there is one, stop and tell me. The last merge commit is the base of your diff. CRITICAL (`safety/**`, `rooms/**`). At most 380 added lines, tests included; tell me before you go over it.

## Why
When a pair has ended for good, the server no longer needs to know when the two called each other. 48 hours after the end nobody can ask for such a call any more (T2), a report keeps its own copy (S2a), and a room whose call is gone is closed by name (T3). So now the rows can go.

## What
1. **One function for one friendship**, in `safety/erase/call-step.ts`, like the consent step: bounded transactions, short limits, a result word, safe to run twice and to be killed at any point. **It has no caller in `src/`**: `ERASING=all` stays refused; loop, `check` and `dry-run` learn of it in S6. One line at the top of the file says so.
2. **Due** is `dueForChatEraseSql`, asked once under the lock before anything goes and again in every statement that destroys something. A suspension is never due. Do not write the condition a second time.
3. **Which calls:** kind `friend` of this friendship only, never `practice` or `open` (they come later, P1). Only a call that is over, and that nothing still works on: no `room_cleanup`, no `room_provisioning`, no pending `livekit_inbox` row for its room, no pending join check. **Never decide by a clock that room work is finished (D-001).** Read who writes these tables and say in the read-back which states of each count as "still working".
4. **Order:** at most 50 calls per transaction, participants first, then calls. `call_refs` stays, reports stay, `call_attendance` and `talk_requests` are not touched.
5. **Locks (F-T-052-1240, a condition of this slice):** the trigger of S2a writes `reports` when a call goes. A transaction that deletes several calls can then deadlock with the clean-up of old reports. Either one call per transaction, or 50 with a short lock limit and a clean new try after `55P03` and `40P01`: say in the read-back which one and why, with the cost for a pair with 5,000 calls. Which locks the calls' own code takes, in which order (pair keys, account keys, the call's row), decides your order; `lock-sites*.test.ts` must know the new place. `e6-s2a-r2-opus/locks.probe.test.ts`, group L3, is a ready schedule.
   A `23503`, because a clean-up row appeared meanwhile, is no failure of the step: that call is not taken yet.
6. **A call that waits.** The result must tell "calls are left that wait for a room" from "nothing left" and from "not due": S6 needs it for `erase_waits_for_room`.
7. **How the loop finds work** (S6): one SQL expression beside the step, for "this friendship still has friend calls", built like `consentEraseWorkSql`. A test compares what the step takes with the map (`emptiedBy: "calls"`). `call_participants` and `calls` are in the map; if another table with that word is there, tell me.
8. **The token door (F-T-052-1280, required before the first call is erased).** `mintPrecheck` answers an old call with two reads and an unknown id with one: about a millisecond apart, so that somebody who kept an id could tell "still there" from "erased". Read `known` in the first statement, so that both take the same way. Measure before and after with the script `e6-t2-r1-opus/time.probe.ts`. Look whether `readCall` and the call's actions have the same difference, and tell me before you change them.
9. **Late events.** After a long stop of the server a late `call.expired`, `call.ended` or `call.missed`, or a webhook, can name a call that this step has just taken. Look at each of them once: does it fail, wait, or put something back? Answer in the read-back.
10. **No migration** is planned. If the step needs an index to find 50 calls of a friendship, show the plan of the query on 100,000 calls and wait for my answer.

## Tests (red first)
- A pair with 120 calls in every final state, with participants, reports on some of them: after the step nothing of the calls is left, `call_refs` and the reports are there, the reports show staff the same four facts as before, and a second run does nothing.
- 47 and 49 hours; a wrong clock; a line that stood still; a suspension only; a deletion while suspended; a block; both people deleted.
- A live or ringing call of an ended pair, a call with a clean-up, a provisioning, a pending webhook row: stays with its participants, and the result word says so; goes at a later run when the work is done.
- Another pair of the same person, and every practice and open call, keep everything, to the byte.
- Two steps at once; the step killed after each transaction and begun again; the step while the clean-up of old reports, a new report on one of its calls, the webhook of its room, the occupancy sweep and a block run (real connections, both orders): nobody deadlocks beyond a new try, no waiting beyond the limits, nothing comes back.
- A room of an erased call that LiveKit still lists is closed by T3's way (once, end to end, with the stub).
- The other person's answers (friends list, reading and acting on the call, token, a new call, report) are the same before and after the step.

## Faults to plant, at least
Clock without line; line without clock; `barred_at` counted as an end; kind not asked; a pending clean-up not asked; a pending webhook row not asked; calls before participants; due not asked again in a deleting statement; no new try after a deadlock (if you take 50); the step without its lock.

**Checks:** `src/safety/**`, `src/calls*`, `src/calls/**`, `src/rooms*`, `src/rooms/**`, `src/staff/**`, `src/report*`, `src/lock-sites*.test.ts`, `t1-*`, `t2-*`, typecheck, lint. I run the whole server suite.

**Trailer:** `Co-Authored-By: Codex <noreply@openai.com>`. Scratch `data/t052-s5/`; databases `yaarian_t052s5_test` and, made by the guard of S1, `yaarian_t052s5_guard_test`: drop both at the end, each with one plain command, program, script and name written out, no variables, no chain; it can take minutes, that is no hang.

First the read-back: five lines, then at most 20 lines of plan with your answers to points 3, 5, 9 and 10. Then stop and wait for my go.
