# T-052 E6 part 2, slice T4: staff are still asked, and told "not stored any more"

Read first: `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` parts C and D, then `e6-design.md` (revision 3a) sections 2, 3 and 5 ("Staff are still asked (426)") in `/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/` (it is not in your worktree), and there `astra-e6r3/check.mts` with `astra-e6r3/traces.md`: the reproduction this slice must close. Work rules: section "Both" of `e6-s1-t1-brief.md` there, except base and trailer below.

**Base:** `git switch -c agent/T-052-t4-staff-question f8c48e076e29b77b95af4f5c5c03cff5cc1b4a2f` (S2b, the profile step; it brings `accounts.profile_erased_at` and contains S1 and S2a). S2b is still in review; if it is repaired, I give you the new head to merge. CRITICAL (`src/staff/**` decides about people). At most 220 added lines, tests included; tell me before you go over it.

## Why
Before a member of staff reads a report about somebody they know, the tool asks first. It knows this from the friendship row or from a block the reader made. Thirty days after an account deletion the friendship row is gone, and then the tool would stay silent and say "were not friends", which may be untrue. It cannot know any more, so it must say that.

## What
1. **A third answer** of `readReport`, asked only when the first question (`you_know_them`) does not fire: at least one profile of a compared pair is erased. The compared pairs are the reader's own accounts with every account of the reporter's and of the reported person's phone (the same ids `raisesQuestion` compares today). `accounts.profile_erased_at IS NOT NULL` on either side is enough. **No date is compared** (F-T-052-426: a clock that was set back made two former friends look as if they had never lived at the same time). It asks too often rather than too rarely; that is decided.
2. **The words** in the menu: "What was between you and these people may be erased, so we can't tell whether you knew them. Do you want to open it? Type yes: ". Then the same way as today: yes reads and the log line is written first, everything else declines through `declineReport`, which must accept this question too and write its `refused` line as today.
3. **Tell nothing about a block against the reader.** The first question does not ask about one, on purpose, because the question would tell of it. The third answer must not either: whether it is asked depends on erased profiles only. Show it with a test: with and without such a block, the same answer.
4. **"Not stored any more".** Where the report says today that the two had no friendship, and a profile of that pair is erased, it says that nothing is stored any more. One function answers both questions (point 1 and this one), so that they cannot differ. `friendshipOf` still decides when a row is there. Look for every place that shows or uses `friendship` (`report.ts`, `screens.ts`, `menu.ts`) and list them in the read-back. The view stays strict.
5. **Nothing is stored** for this: no column, no table, no migration, no note in the log that names the reason.
6. **Every way to a report:** the list, "open the next report of this pair", re-reading after a decision, `livePairOf`. Say in the read-back which of them ask today, which do not, and why the third answer follows the same rule.
7. A reader who has no own account given (`mine` is empty) is not asked today. Nothing changes there; say so in a test.

## Not yours
Blocks, the profile step, the last step (S6), `packages/shared`, the wording of the first question. The backend README gets one or two sentences where it describes the question, if it does.

## Tests (red first)
- The saved reproduction in your own words: a friendship, one side erased (also with `closed_at` before `since`, the clock set back), the friendship row deleted as the last step will do it: asked before with the first question, afterwards with the third, never silent.
- Erased: the reader's own older account; the reporter; the reported person; an older account of the same phone of one of them; nobody (not asked).
- The friendship row still there and a profile erased (day 28 to 30): the first question, not the third, and the report still shows the friendship.
- A block by the reader against an erased account: the first question. A block against the reader: no difference.
- yes, no, Enter, and a decline of a question that is no longer raised; the log lines of each, word for word as today.
- The report's friendship line in the four cases: friends, friends earlier, never friends, not stored any more.
- The terminal test that shows the new question once on the real screen, also at 80 columns.

## Faults to plant, at least
Only the reported person compared; only the reader's side; dates compared as in the old idea; the block against the reader counted; the third question put before the first; `declineReport` not knowing the question; "were not friends" left standing.

**Checks:** `src/staff/**`, `src/safety/**`, `src/lock-sites*.test.ts`, everything else that names `readReport`, typecheck, lint. I run the whole server suite.

**Trailer** and seat: I name them in the message that starts you. Scratch `data/t052-t4/`; databases `yaarian_t052t4_test` and, made by the guard of S1, `yaarian_t052t4_guard_test`: drop both at the end, each with one plain command, program, script and name written out, no variables, no chain; it can take minutes, that is no hang.

First the read-back: five lines, then at most 15 lines of plan with your answers to points 4 and 6. Then stop and wait for my go.
