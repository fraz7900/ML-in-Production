# T-052 E6 part 2, slice S4: the consent step

Read first: `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` parts C and D, then `e6-design.md` (revision 3a) sections 2, 3, 5 and 6 in `/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/` (it is not in your worktree). Work rules: section "Both" of `e6-s1-t1-brief.md` there, unchanged, except base and trailer below.

**Base:** two reviewed heads, joined by you: `git switch -c agent/T-052-s4-consent-step 997675bb9a956f23bce69dc1532e12d3e8bf08cb` (S1, the map), then `git merge 09bc5e81b64b9492c1df252bdde52e85fc13d47e` (T1, 404 for ended pairs). No conflict is expected; if there is one, stop and tell me. The merge commit is the base of your diff. CRITICAL (`safety/**`; perhaps `consent/**`). At most 300 added lines, tests included; tell me before you go over it.

## Why
When a pair has ended for good, what the server still knows about who allowed calls to whom, from which phone and when, has to go. It is private: nobody was ever told the other one's switch.

## What
1. **One function for one friendship**, in `safety/erase/consent-step.ts`, built like `chat-step.ts`: bounded transactions, short limits, a result word, safe to run twice and to be killed at any point. **It has no caller in `src/`**: `ERASING=all` stays refused; loop, `check` and `dry-run` learn of it in S6. Say so in one line at the top of the file.
2. **Due** is `dueForChatEraseSql` (ended for good, by the line AND by the database's clock), asked again in every statement that destroys something. A suspension is never due. Do not write the condition a second time; if its name no longer fits, tell me, do not rename it.
3. **Order,** under `lockPairKeys(…, "exclusive")` in each transaction: `consent_ops` by 500, `consent_writers` by 500, then in one last transaction `consent_owners`, `consents`, `pair_notice` and the consent columns of the friendship row (both confirmed revisions and values empty, generations and write stamps 0, `warmed_up_at` empty). Deleting a writer cascades to its operations: so a writer goes only when it has none left, or the bound of 500 is not true.
4. **Who may still write or read** after the end. T1 made the routes answer 404 for an ended pair. Look at everything that runs without a request and at every read that expects a row: the notice job and its sweep, the warm-up edge, the switching off of consent when somebody blocks, the raise of `CONSENT_ERA` (table locks), the join check, the push. For each: can it put something back after the step, wait for the step, or fail because a row is missing? Name them in the read-back with the answer.
5. **How the loop will find work** (S6): one SQL expression for "this friendship still has something for the consent step", beside the step, built from the same list of tables and columns as the step. A test compares that list with the map (`emptiedBy` "consent"): a new consent column that nobody empties must turn it red.
6. **No migration** is planned. If you think that one is needed (an index, a mark), say why in the read-back and wait.

## Tests (red first)
- A pair with both switches on, several phones, 1,100 operations, a confirmed state and a notice: after the step nothing is left, all checks of the tables hold, and a second run does nothing.
- 47 and 49 hours; a wrong clock; a line that stood still; a suspension only; a deletion while suspended; a block; both people deleted.
- Another pair of the same person keeps everything, to the byte.
- Two steps at once; the step killed after each transaction and begun again; the step while a block, a raise of the era, a notice job and a v3 write are under way (real connections, both orders): nobody deadlocks, no waiting beyond the limits, nothing comes back.
- The other person's answers (chat, friendship list, consent routes old and new, calls, report) are the same before and after the step.
- Staff: the question whether two people knew each other, and the report screen, are the same before and after.

## Faults to plant, at least
Clock without line; line without clock; `barred_at` counted as an end; writers before operations; the step without the key; one column left out (once at the friendship row, once in the list for the loop); the last transaction split so that a kill leaves owners without consents; due not asked again in the last transaction.

**Checks:** `src/safety/**`, `src/consent*`, `src/consent/**`, `src/calls/**`, `src/staff/**`, `src/lock-sites*.test.ts`, `t1-*`, typecheck, lint. I run the whole server suite.

**Trailer:** `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`. Scratch `data/t052-s4/`; databases `yaarian_t052s4_test` and, made by the guard of S1, `yaarian_t052s4_guard_test`: drop both at the end, each with one plain command, program, script and name written out, no variables, no chain; it can take minutes, that is no hang.

First the read-back in five lines and at most 15 lines of plan, with the list of point 4. Then stop and wait for my go.
