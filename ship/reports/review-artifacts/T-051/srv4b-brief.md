# srv4b: the small rest of the server slice srv4 (T-051)

Branch `agent/T-051-srv4-small`, start `118a42a4193a3aeaa2e86473b58448aff9ef91bf`. A fresh Opus and a fresh Astra both gave PASS there. What they still found is small and mostly about tests; it is repaired now, together with three small points of the review of the joined tree, so that one last pair of reviews reads the final head. About 150 changed lines at most. No behaviour of the server changes.

**The goal:** the tests of the start and the stop prove what they say, and do not turn red on a slow machine without a fault.
**The larger feature:** the server of the first outside test; GitHub's required check runs these tests on a machine with few cores.

| Finding | What must be true afterwards |
|---|---|
| F-T-051-611 = 621, `index-shutdown.test.ts` | The 571 cases measure from the moment the stalled step begins, not from the start of the child. The child keeps its 20 s to start. The outer limit of the test holds start + earlier step + 5 s + clean-up. Proof: a start that is 8 s slower (planted) stays green. |
| F-T-051-612, the same file | Without `canWaitForChild = false` a case is red (a kill error with a child that really still lives; the test ends that child itself afterwards), and without `controller.abort()` a case is red. If one of the two needs more than about 30 lines, stop and say so. |
| F-T-051-622, `lock-sites.test.ts` | The read-only insert cases also hold a lower-case and a mixed-case insert. |
| F-T-051-613, `lock-sites.ts` | The note does not blame a comment when the statement is real (`SELECT '--'; DELETE FROM account_erasures`): word it as a condition, e.g. "Only the reading that keeps SQL comments found this hit: if it is a note, put it in a // comment outside the SQL." Rules and lists stay as they are. |
| F-T-051-610 = 620, `app.ts` | NO change of behaviour. One comment line at the check behind the ping says the truth: a plain `app.close()` during the ping reaches `preClose` only after this hook, so the intervals may start and are then ended by the same close. Add one case that proves it: after such a close no interval is left. |
| F-T-051-601, 602, `app.ts` | No change of the code. The reviewer's ready probe (`j5-o/stop.probe.test.ts` beside this file) becomes real cases: a failing close of either job keeps neither the other job nor the pools from closing, and is told; a late start hook after the close began starts neither job. Put them where the other stop tests of the two jobs are. |
| F-T-051-603, `app.ts` comment and backend `README.md` | The list of who uses the maintenance pool names the small cleaning and the erase loop. The README sentence about chats of replaced accounts that must be found by hand agrees with what `ERASING=chats` does. Words only. |

Evidence: `srv4-o/`, `srv4-s/`, `j5-o/` beside this file; `data/reviews/t051-srv4-opus.json`, `t051-srv4-astra.json`, `t051-j5-opus-with-findings.json` in the main checkout.

**Must not change:** older expected answers; the lists of allowed files; `safety/erase/*`, `staff/*`, `packages/shared`, migrations, `package.json`. F-T-051-581 and 600 stay in the backlog.

**How:** these are tests of code that is right, so a red commit first makes no sense except for 611 and 613: show those red before the repair in your table. For 601, 602, 612 and 622 plant the fault that each new case must catch, one by one, module cache off, proven loaded, restored in a `finally` block. Table in `data/srv4b/pr-body.md`. Checks: the touched test files, `lock-sites.test.ts` whole, typecheck, lint. NOT the whole suite: I do that.

**Rules:** own database `yaarian_srv4_test` on 127.0.0.1, dropped by you by its full name; end only processes that your own test started; one worker; each check within about a minute. Commit with your usual trailer; push only your own branch by name, once, at the end. No heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; no install, fetch, container, pull request, push to `main`, force-push; no subagents. Leave `data/orch-srv4/` alone: my own test run works there. A dcg block or a refused request: stop, report code and command (own tracked source and test files, and own scratch, may then be edited with the Edit tool: D-162, D-583). Skip `shipctl report` (the task is unknown there). Leave your scratch until I copied it.

**First answer, then stop (five lines):** the goal; the larger feature; what you must not touch; what depends on it; what you do not know.
