# Review of the staff command with K3m (T-053 and T-055, CRITICAL): fresh Astra = S, fresh Opus = O

You wrote none of it. **`k3stack2-review-brief.md` beside this file holds in full:** what the command does, reading list, the two parts and their bases, questions, rubric, rules, result format. This page says only what is different. The exact head stands in your start message. The user allowed this repair (D-568); goal: `k3m-brief.md`; the builder's report, claims: `k3m-build/pr-body.md`.

The one rule K3m brings in: **a page about a person or a report is always drawn from a new reading; what is kept from before says only what HAPPENED, never how things are now or what will work next.** `DecisionOutcome { shown, kept }`: `shown` stands once, right after the decision; `kept` is what stays after Enter.

- **S:** Astra reviewed K3l at `db08f5f1`: FAIL (`data/reviews/t05{3,5}-k3l-astra.json`, probes `k3l-s/`, `REPLAY.md`). Your delta is `db08f5f1a3592a8e8bf1f9a997ad06f90aace91b..<head>` only.
- **O:** no Opus review of the stack was ever finished. Your subject is the whole stack from the two bases, questions 1 to 5 of the older brief, with K3l and K3m as its newest parts. Use the old probes (`k3l-s/`, `k3kstack2-s/`, `k3kstack2-o/`, `k3stack-o/`), trust none of their conclusions.

**Do (S: all of it; O: 1 to 3 beside your own five questions)**
1. Every row of `k3m-brief.md` by the old probe, unchanged where it can run: 055-393; 053-754 = 055-394; 053-752 = 055-392; 053-750, 751; 753.
2. **The sorting, sentence by sentence.** Go through every sentence that can come into `shown` or `kept` (`ANSWERS`, `CLOSINGS`, `INVITE_ERRORS`, `WORDS`, `closedMeanwhile`, the lost-phone answers, `stateLine`). Is there one in `kept`, in `sticky` or in the last line (`FINAL_DECISION`) that another staff member, the person or time can make false or misleading while it still stands? Something that happened and stays true for ever is no finding.
3. **Is anything lost or said twice?** "Done.", "A code was made.", "It is not known …", "Not read.": in all four loops (main menu, report list, report, in force now), after one and two Enters, after a page that cannot be read, after going back. A decision that was done must never look as if it was not.
4. **Ctrl-Z and `fg`:** only the code page and the plain main menu come back from memory, at the same and at another width. Is the code still there, exactly once, and gone after Enter? Does a confirmed word typed after `fg` never do anything? Half a word typed before Ctrl-Z?
5. Is there one `open_report` line for each opening, no more and no fewer, also after "no" to another report?
6. The older tests that were changed (`k3k-resize.test.ts`, `k3l-terminal.test.ts`, `k3k-repro.test.ts:217`, `k3i-terminal.test.ts:10`): do they ask for no less than before, apart from the behaviour the rule replaces?
7. Your own faults, at least six, not the builder's: file cache off, each proven loaded.

**Known, not to be reported again:** 720 to 724; a direct rename in SQL; no paging by handle; `src/staff/**` not yet in `ship/critical_paths.txt`; wording that you only like better.
**New ids:** S `F-T-053-780` to `789`, `F-T-055-435` to `439`, scratch `data/k3m-s/`, database `yaarian_k3ms_test`. O `F-T-053-760` to `779`, `F-T-055-396` to `399`, scratch `data/k3m-o/`, database `yaarian_k3mo_test`. Results `t053.json` and `t055.json` there, each with a `verdict` at the exact head.
The orchestrator ran all of `src/staff`, the lock scan, typecheck and lint at the head: do not repeat them as a whole.
