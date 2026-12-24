# T-039 S4.4d2, the recorder made simpler (the user's decision D-457, question 9a)

Two real Android phones call each other for five minutes; the computer records what happens, each thing with its time; two readers then judge the run from the record (D-450). After three rounds the reviewers still found rare cases in which a time is narrow and WRONG, all because the recorder tries to compute right times although a phone's clock was set, or the computer slept, in the middle of the run. **The user decided: such a run does not count and is repeated.** Less code, not more.

Read (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): D-450, D-451, D-455, D-457 in `ship/decisions.md`; `data/reviews/s4-4d2-astra-r1.json` and `s4-4d2-opus-r3.json` (the findings with their evidence); the reproductions in `ship/reports/review-artifacts/T-039/s4-4d2-astra-r1/` (`time.mts`, `loops.mts`, `storage.mts`, `gate.mts`, `db.mts`) and `s4-4d2-opus-r3/`; `s4-4d2-brief.md` (what the recorder is for), `t039-s4-line-format.md`, `t039-s4-harness.md` sections 4 and 6.

## Part A: branch `agent/T-039-s4-4d2-simple` from `5cc53cd3`
1. **A disturbed run (1601, 1602, 1603, 1721, 1722; `phone-record-time.ts`).** The run is *disturbed* when
   - two answers of a phone's clock, one after the other, do not fit together (the clock was set), or
   - the computer's steady clock and its wall clock have moved apart by more than 1 s since the last look (it slept, or its clock was set); look at least once a second while recording.

   Then the record says so at its top with the reason and between which moments, **no line, dump or server fact of that run gets a time that could be compared with a limit**, the person reads at once: "Phone 1's clock was changed. This attempt does not count. Press Ctrl-C and start again." (the same for the computer), and the hint says "not known". Everything that computes around set clocks (`passedTwice`, the late end of a "slower" line, `untrustedFrom` and what hangs on it) goes away.
2. **An undisturbed run:** the time of a line lies between the two clock answers around it, widened by a fixed margin for ordinary drift between them (500 millionths of the time between the two answers, rounded up to at least 50 ms). No answer before or after it, or more than 60 s between the two: no time. The log's delay after the event keeps widening the early end as now.
3. What cannot be noticed is one sentence in the comment and one on the readers' page: a clock set AND set back between two answers.
4. **1604:** only a new, accepted line of our app counts and announces "the log is back". **1605, 1606:** the server facts (calls, and whether the block stands) come from ONE statement, so nothing is asked after Ctrl-C and the two always belong together, also when there is no call. **1607:** present means the answer is exactly `device`. **1608:** if the note "a recording runs" cannot be written, the recording does not begin and the person is told. **1609:** the text of a rejected line is never kept, not even in memory. **1610:** the partial file is always a new one of its own (exclusive, owner only). **1611, 1723:** the time from which the log is read again is rounded DOWN; lines seen twice are dropped as now. **1704:** the test looks at the note before the clean-up replaces it.
5. Red first: the reviewers' cases for 1601 to 1606, 1608, 1609, 1611 (where a case expects a right time in a disturbed run, it now expects "disturbed" and no time). A small random test over clock worlds stays: undisturbed worlds never have a wrong time; every world with a set clock that shows in two answers is "disturbed".

About 300 changed lines with tests, and `phone-record-time.ts` should get SHORTER. Past 380 tell me at that moment.

## Part B: the table and the readers' page, branch `agent/T-039-s4-4d2-table` from `fe6882d6`
Merge part A in (ordinary merge). The table's first line for a disturbed run: `!! DOES NOT COUNT: <reason>`; rows about clocks that no longer exist go; the page `docs/phone-run-rules.md` says "A run whose first line says DOES NOT COUNT is repeated; do not judge it." and loses its sentences about jumped clocks. The set of test records stays valid; one with a set clock is added or changed. About 60 lines.

## Rules
- Files with your write tool and full paths; short plain commands, about a minute each, independent ones side by side; no heredoc, no variable in a redirect, no `rm` or `mv`. A blocked command is reported with its code; nobody uses `dcg allow-once`. Scratch only in `data/<name>`, cleaned at the end with `agent-scratch-clean`. No fetch, no install, no pull request. Push each branch once (ordinary push); nobody pushes to `main`, force-pushes or deletes a branch.
- **The user may be testing with two phones on this computer** (folder `t-039-201-review-opus`): never touch that folder, its processes, ports (3000, 8081, 17880, 17881) or the adb server. No phone, no real `adb`, Docker, LiveKit or Metro. Before the script tests: `pgrep -af "phone-call-test.ts"`.
- Checks: the script tests, the scripts' type check, lint, the three jest phone files, `bash scripts/check.sh`. A deliberate fault for each point of part A must turn a test red.
- Texts `data/pr-t039-s4-4d2-simple-body.md` and `data/pr-t039-s4-4d2-table-body.md` (what changed, tests, limits), without results of reviews.
- Finish with: both heads, lines, each finding with its test, results, what you are not sure of.
