# Review: T-052 E6 part 2, slice T2 (an old friend call is no longer known)

You are a fresh reviewer; you did not write this. CRITICAL slice (`calls/**`, `rooms/**`, `safety/**`): one Opus and one Astra review at the same head.

**Head** `65dbf8e250c9d0dd399e260ff8566c3259f2557a` on `agent/T-052-t2-old-calls-404`, **base** `09bc5e81b64b9492c1df252bdde52e85fc13d47e` (slice T1). 333 added lines, 24 of them source; the size is accepted.

**Read:** `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` part D, `docs/review-protocol.md`; in `/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/`: `e6-t2-brief.md` (what was asked), `e6-design.md` sections 2, 3 and 5, `e6-t2-build/pr.md` and its logs (only after your own first look). The rules of work are in `e6-s1-review-brief.md` from "**Findings:**" on; they hold here, with the ids, names and the database below.

## Questions
1. **Can anybody tell** an old call (its pair ended before the line) from an id that never existed, by status, body, headers, order of refusals, a wait, or a side effect? At every door and for every action, for caller and callee, also with an old app version's headers, with a session that did not accept the call, and with a clean-up still pending.
2. **Is any living person hurt?** A call of an open pair, or of a pair that ended less than 48 hours ago, must be answered exactly as on the base: live, ringing, ended, with a clean-up pending. Try a block during a live call, then the end by each side.
3. **The rule itself** (`callKnownSql`): a call without a friendship row, a friendship with several calls, a pair that ended twice for different reasons, a suspension that is lifted, no row in `erase_line`, both people deleted. Is it the same rule as for reports (`safety/routes.ts`), in every case?
4. **What S5 may rely on:** everything that `dueForChatEraseSql` lets S5 erase must be unknown at the doors before. Look for a state in which a call is due and still known.
5. **The gap between look and lock:** the brief says that no second look is needed. Try to break it, with real connections: the line moves, or the row goes, between the look and each lock, also in the second transaction of an action and in the token's repair attempt.
6. **Are there other doors?** Any reply, event or push that still shows a friend call of a pair that ended before the line.
7. **Tests:** would each new test fail for the right reason? Plant faults of your own, one at a time, and prove each was loaded. The builder says that the three "deleted in between" tests and the suspended-viewer test only guard behaviour of the base: judge whether that is enough. One older line was changed on purpose (F7 case 8, 403 becomes 404 after 49 hours).

**Checks:** `src/calls/**`, `src/rooms/**`, `src/safety/**`, `src/lock-sites*.test.ts`, `t1-*` and `t2-*` tests, typecheck, lint. The whole server suite is mine.

**Ids:** Opus F-T-052-1280 to 1299, Astra F-T-052-1300 to 1319. **Databases:** `yaarian_t052t2o_test` (Opus), `yaarian_t052t2a_test` (Astra); dropped at the end with one plain command, program, script and name written out, no variables, no chain (it can take minutes, that is no hang). **Scratch:** `data/t052-t2-o/` or `data/t052-t2-a/`, with `result.json` (head, base, verdict, summary, findings as in the brief named above). Leave it until I have copied it.

First the read-back in five lines, then stop and wait for my go.
