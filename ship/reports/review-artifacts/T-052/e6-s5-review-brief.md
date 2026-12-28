# Review: T-052 E6 part 2, slice S5 (the call step)

You are a fresh reviewer; you did not write this. CRITICAL slice (`safety/**`, `rooms/**`, `db.ts`): one Opus and one Astra review at the same head.

**Head:** named in my go, on `agent/T-052-s5-call-step`. **Base:** `cf570e02fc68e355734e899a37ab659db66f7bc6` (T1, T2, T3, S1 and S2a joined; each is reviewed on its own, what they contain is out of your diff). At most 380 added lines.

**Read:** `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` part D, `docs/review-protocol.md`; in `/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/`: `e6-s5-brief.md` (what was asked), `e6-design.md` sections 2, 3, 5 and 6, `e6-s5-build/pr.md` and its logs (only after your own first look). The rules of work are in `e6-s1-review-brief.md` from "**Findings:**" on; they hold here, with the ids, names and the database below.

**Decided:** the step has no caller (`ERASING=all` stays refused, S6 wires it up); a suspension is never due; practice and open calls stay (a later slice); `call_refs`, reports and `call_attendance` stay; no migration; the step takes only the pair's key, exclusive.

## Questions
1. **Can it erase a call it must not?** A pair that is friends, only suspended, ended for less than 48 hours; a wrong clock; a line standing still, missing or moving inside the call; another pair of the same person; a practice or open call. Is only the pair's key enough: which change of due or of the pair does it not keep out, and does every deleting statement notice it?
2. **Can it take a call that something still works on?** Read every writer of `room_cleanup`, `room_provisioning`, `livekit_inbox`, the join check and the occupancy sweep: is there a moment between their read and their write in which the step finds "nothing works on it"? Real connections, both orders. Is a room then left open with people in it, or a clean-up lost? (D-001: never by a clock.)
3. **Can a call that is due stay for ever?** Every state the real code can leave a call and its room rows in, also after a crash; a released provisioning; a webhook row that is never done. Does the result word tell the operator the truth in each of them?
4. **Can something come back or fall over?** A late event, push, webhook, report, retry or token request that names an erased call. Does anything answer 500, or show which of two people did something?
5. **Locks and waiting:** the step against the clean-up of old reports, a new report, a block, an account deletion, the end of a call, two steps at once. Deadlocks beyond the one new try, waits beyond the limits. What does the caller see when the one-second limit runs out (S6 will loop over it): can a pair with many reported calls never finish?
6. **5,000 calls of one pair, 100,000 calls of others:** the plan of each statement, the time of one transaction, how long the pair's key and the reports are held.
7. **The token door:** `mintPrecheck` now decides in one statement. Is any answer, its order or its content different from before, for each state of a call, each viewer and each reason of refusal? Does the comparison under the call's lock still see the same fields? Measure an old call against an unknown id (`e6-t2-r1-opus/time.probe.ts`).
8. **The lock scan:** `lockErasePair` is a new helper. Would the scan still turn red when a later slice uses it in a wrong place or order, or in a request of a user?
9. **Tests:** plant faults of your own, one at a time, and prove each was loaded. Do the assertions changed after the red commit `b58aaf5e` still say at least what they said there? Which test proves a path only with a planted trigger that no real path can reach?

**Checks:** `src/safety/**`, `src/calls*`, `src/calls/**`, `src/rooms*`, `src/rooms/**`, `src/staff/**`, `src/report*`, `src/lock-sites*.test.ts`, `src/t1-*`, `src/t2-*`, typecheck, lint. The whole server suite is mine.

**Ids:** Opus F-T-052-1360 to 1379, Astra F-T-052-1380 to 1399. **Databases:** `yaarian_t052s5o_test` (Opus), `yaarian_t052s5a_test` (Astra), and the second one that S1's guard makes beside it (`yaarian_t052s5o_guard_test`, `yaarian_t052s5a_guard_test`); dropped at the end, each with one plain command, program, script and name written out, no variables, no chain (it can take minutes, that is no hang). **Scratch:** `data/t052-s5-o/` or `data/t052-s5-a/`, with `result.json`. Leave it until I have copied it.

First the read-back in five lines, then stop and wait for my go.
