# Review: T-052 E6 part 2, slice T4 (staff are still asked, and told "not stored any more")

You are a fresh reviewer; you did not write this. CRITICAL slice (`staff/**` decides about people): one Opus and one Astra review at the same head.

**Head:** named in my go, on `agent/T-052-t4-staff-question`. **Base:** `f8c48e076e29b77b95af4f5c5c03cff5cc1b4a2f` (S2b, the profile step; reviewed on its own, what it contains is out of your diff). About 250 added lines.

**Read:** `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` part D, `docs/review-protocol.md`; in `/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/`: `e6-t4-brief.md` (what was asked), `e6-design.md` sections 2, 3 and 5 ("Staff are still asked (426)"), `astra-e6r3/check.mts` with `traces.md` (the reproduction to be closed), and `e6-t4-build/` (only after your own first look). The rules of work are in `e6-s1-review-brief.md` from "**Findings:**" on; they hold here, with the ids, names and the database below.

**Decided:** it asks too often rather than too rarely, no date is compared; a reader with an erased older account of their own is asked on every report; a reader without an own account is never asked; nothing is stored about why somebody was asked; the wording of both questions; the last step (S6) that deletes the friendship rows is not there yet.

## Questions
1. **Is somebody ever not asked who may have known one of the two?** Every way in which the row can be gone: read in `e6-design.md` what S6 deletes and when, and look for a case in which a friendship row or a block is gone and NO profile of the compared accounts is erased (account replacement, the same phone with several accounts, an account without a phone record, a chat erased while both accounts live, a rolled back profile step, a restored backup). Old account ids that `lineOf` no longer finds after the profile step: does the erasing take away what `lineOf` compares?
2. **Every way to a report:** the list, the next report of the pair, reading again after a decision, `livePairOf`, a decision that needs the report open. Can one of them show a report without the question, or stop with the wrong words, or go round for ever, when the answer is `cannot_tell`? Also when the answer changes between two reads (the profile is erased or the row deleted while the report is open).
3. **Is the screen true?** "No friendship is stored", "not stored any more", "were friends": for each combination of row there or gone, profile of each side erased or not, older accounts. Does another place still say or decide something from a missing friendship (`others`, the counts, `livePairOf`, the lists, the confirmation screens)? The interests and languages line, also when the person had chosen none before.
4. **Does it tell something it should not?** A block against the reader; that an account of the reader's phone or of somebody else's is the older one of a person; that somebody deleted an account. Compare what staff see today for a closed account.
5. **The log:** yes, no, Enter, a decline of a question that is no longer raised, the line written before the report is shown. Word for word as before for the first question?
6. **Order and locks:** the two reads (rows first, then erased profiles) with a real second connection in both orders; does an order exist in which both find nothing? `declineReport` and `readReport` decide the same?
7. **Older tests:** four files got a cast (`as Friendship | null`) because the type is now a union. Would each of these assertions still turn red if the answer became `not_stored`?
8. **Tests:** plant faults of your own, one at a time, and prove each was loaded. Which sentence of the brief has no test?

**Checks:** `src/staff/**`, `src/safety/**`, `src/lock-sites*.test.ts`, everything else that names `readReport`, typecheck, lint. The whole server suite is mine.

**Ids:** Opus F-T-052-1480 to 1499, Astra F-T-052-1500 to 1519. **Databases:** `yaarian_t052t4o_test` (Opus), `yaarian_t052t4a_test` (Astra), and the second one that S1's guard makes beside it (`yaarian_t052t4o_guard_test`, `yaarian_t052t4a_guard_test`); dropped at the end, each with one plain command, program, script and name written out, no variables, no chain (it can take minutes, that is no hang). **Scratch:** `data/t052-t4-o/` or `data/t052-t4-a/`, with `result.json`. Leave it until I have copied it.

First the read-back in five lines, then stop and wait for my go.
