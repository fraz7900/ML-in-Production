# K3m: one rule for what the staff screen may still say (T-053 and T-055, CRITICAL)

**Starts only after the user's yes to question 62 (D-567).** Part of: the staff command, needed before the first small test (`docs/project-map.md`). Branch `agent/T-053-k3m-one-rule` from `db08f5f1a3592a8e8bf1f9a997ad06f90aace91b` (head of K3l). Read `k3l-brief.md` (its rules hold here), D-549, `docs/lessons.md` Parts C and D. Findings: `data/reviews/t053-k3l-astra.json`, `t055-k3l-astra.json`; reproductions `k3l-s/` beside this file (`REPLAY.md`), main checkout, read only.

**Why again.** Five passes repaired one stale sentence each. The cause is one: the screen keeps text that says how things ARE and shows it later, when they are different. So this pass does not mend sentences. It brings in one rule and removes what breaks it:

> **A page about a person or a report is always drawn from a new reading. What is kept from before says only what HAPPENED, never how things are now or what will work next.**

| Point | Repair |
|---|---|
| 055-393 (MAJOR) | After Enter the page is new, but the kept notice still says "Now the bio has other text." `decideOnReport` (and `liftFrom`, whose list has the same Enter) give two parts back: what happened, and how things were found. Both are shown once, right after the decision. An Enter keeps only what happened |
| 053-754 = 055-394 (MAJOR, older) | `report()`: "no" to the question before another report draws the first report from memory. Read it again first, without a second `open_report` line, as Enter does; keep "Not read." |
| 053-752 = 055-392 (MAJOR, older) | `terminal.ts`: after Ctrl-Z and `fg` no page about a person or a report is drawn from memory, at any width. One sentence: "Press Enter to read the page again." It takes the place of the sentence about the width. Only two pages come back as they were, because they hold nothing that can grow old: the code page (its code is shown only once and must not be lost) and the plain main menu without a kept sentence. A confirmed word typed after `fg` never does anything: as today after a changed width |
| 053-750 (MAJOR), 751 (MINOR) | The last line and the sentence on the page promise "type code", and it can be wrong. They say what happened and where to look, no promise: "That account was closed already. Nothing was done. Look the handle up again in Somebody lost their phone." The lookup itself says what is possible. Go through every sentence of `FINAL_DECISION`, `closedMeanwhile` and `CLOSED_RETRY` with the same rule |
| 053-753 (MINOR) | Test only: the code appears exactly once on ALL pages, with or without spaces |

**Allowed:** `menu.ts`, `terminal.ts`, sentences in `main.ts`, and in `decisions.ts` only the shape of what is given back, never a check or a transaction. `codes.ts`, `read.ts`, `report.ts`, `decide.ts` keep their product lines. The product code should not grow by more than about 40 lines; what the rule makes needless goes away.
**Older tests:** those that ask for exactly the old behaviour (redrawn after `fg` at the same width; "type code." in the last line; the width sentence) may change. Send me the list first, one line each: file, line, old and new. Every other test stays unchanged.

**Order.** Read-back in five lines, then wait. First commit: 750, 752, 754, 393 as red tests in `src/staff/k3m-rule.test.ts` (tmux ones in `k3m-terminal.test.ts`). Then the repair, then 753. Then a survey in `data/k3m/pr-body.md`: every place that prints a kept sentence or a kept page, and why it keeps to the rule. Then your faults one by one, cache off, proven loaded: at least each repair taken back; a second `open_report` line; the code lost after `fg`; "Done." lost by Enter; a confirmed word accepted after `fg`; the kept part also in the list "in force now"; and one for each new test.
**Checks:** the new files, `src/staff/k3*.test.ts`, typecheck, lint. NOT the full staff run: I do that. Own test database `yaarian_k3m_test`, dropped by its full name; own tmux socket. **Rules and trailer:** as in `k3l-brief.md`.
