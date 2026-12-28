# Review: T-052 E6 part 2, slice S4 (the consent step)

You are a fresh reviewer; you did not write this. CRITICAL slice (`safety/**`, `consent/**`): one Opus and one Astra review at the same head.

**Head:** named in my go, on `agent/T-052-s4-consent-step`. **Base:** `e154f96b`, the merge of S1 (`997675bb`) and T1 (`09bc5e81`); I name it in full in the go. About 450 added lines, 370 of them tests; the size is accepted.

**Read:** `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` part D, `docs/review-protocol.md`; in `/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/`: `e6-s4-brief.md` (what was asked), `e6-design.md` sections 2, 3, 5 and 6, `e6-s4-build/pr.md` and its logs (only after your own first look). The rules of work are in `e6-s1-review-brief.md` from "**Findings:**" on; they hold here, with the ids, names and the database below.

**Decided:** the step has no caller (`ERASING=all` stays refused, S6 wires it up); a raise of `CONSENT_ERA` leaves friendships without `consent_owners` alone; the step takes the era row FOR SHARE first; "due" is asked once under the pair key and again in every statement that destroys; the name `dueForChatEraseSql` is taken up in S6.

## Questions
1. **Can it take something it must not?** A pair that is open, only suspended, not yet 48 hours past, or another pair of the same people (an old and a new friendship). Wrong clock, line standing still, line or clock moving inside a call.
2. **Can something stay or come back** after the step said it was done? Everything that runs without a request (notice job and sweep, warm-up, delivery, sweeps of rooms, the raise of the era, a start of an older server version) and every request under way at that moment, also old app versions (v1, v2 consent). Real connections, both orders.
3. **Kill it anywhere:** after any statement and any commit. Is the rest always found again by `consentEraseWorkSql`, and never a pair left half done that some code cannot read?
4. **Locks and waiting:** the order (era row, pair keys, rows) against every other holder. Who can wait for the step, how long at worst, and can the step starve or be starved? Is a lock on the era row a danger for the start of a server?
5. **The one line in `consent/era.ts`:** is there any living friendship without `consent_owners`, now or after a restore? What would a receipt of an old generation do then?
6. **Do the list, the statements and the map say the same?** A new column or table of consent: what turns red?
7. **What another person, or staff, can notice** of the step: replies, order, time, events, pushes.
8. **Tests:** plant faults of your own, one at a time, and prove each was loaded.

**Checks:** `src/safety/**`, `src/consent*`, `src/consent/**`, `src/calls/**`, `src/staff/**`, `src/lock-sites*.test.ts`, `t1-*`, typecheck, lint. The whole server suite is mine.

**Ids:** Opus F-T-052-1320 to 1339, Astra F-T-052-1340 to 1359. **Databases:** `yaarian_t052s4o_test` (Opus), `yaarian_t052s4a_test` (Astra), and the second one that S1's guard makes beside it (`yaarian_t052s4o_guard_test`, `yaarian_t052s4a_guard_test`); dropped at the end, each with one plain command, program, script and name written out, no variables, no chain (it can take minutes, that is no hang). **Scratch:** `data/t052-s4-o/` or `data/t052-s4-a/`, with `result.json`. Leave it until I have copied it.

First the read-back in five lines, then stop and wait for my go.
