# Small leftovers in one bundle (T-048, T-051). SMALL. One pull request

Read first `PROJECT.md`, `docs/project-map.md`, Parts C and D of `docs/lessons.md`. Then answer in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and stop. The orchestrator says go and names the base commit, which is main after #218.

- **Goal:** three small points that reviewers left for later. None can be reached in ordinary use; the aim is that the code and one test say exactly what they mean.
- **Larger feature:** report and block (T-048), and the first outside test's server (T-051).
- **Branch:** `agent/T-048-small-bundle`. Evidence of the findings: `T-048/f10-s/` and `T-048/f10-o/`, `T-051/dress-fix5-s/` and `T-051/dress-fix5-o/`, each with a `REPLAY.md`, under `ship/reports/review-artifacts/` in the main checkout.

## What changes

1. **F-T-048-850 (= 855), `apps/mobile/src/viewmodel/safetyOutbox.ts`, `started()`:** after `close()` it writes the report's key, with its words, into `written`. A closed box returns 0 at once and keeps nothing. Check every caller with 0: `settled(0)` and `keep(…, 0)` on a closed box change nothing either.
2. **F-T-048-851, same file, `retry()`:** if a listener closes the box while `reportUnderWay(true)` or `setSending(…, true)` tells its listeners, `sendAgain` still marks the report as on its way. After a close nothing is marked and nothing is sent. The guard stands where it covers both the Block and the report.
3. **F-T-051-780 (= 785), `services/backend/src/upgrade.test.ts`, "lets go after the time limit where the answer never goes out":** the time is taken at the server's `connection` event, but the limit starts at its `upgrade` event. Take it at `upgrade`. The wait for the acceptance, the pause of 500 ms, the look at `held`, the limit of `letGo` and the 2,500 ms stay as they are.

Nothing else. No other behaviour of an open box changes. No contract, no package, no database change. Existing tests are neither changed (except point 3) nor removed.

## Proof

For 1 and 2: the reproductions as tests in `apps/mobile/__tests__/`, red first for the right reason (an AssertionError and a test count), then green unchanged. One planted fault for each guard: without it, its own test is red. For 2, one test each for a close during the Block's and during the report's notice; if one of them cannot happen, say why instead.

For 3, cache off (`--no-fsModuleCache`), each proven loaded:

| Fault or stand-still | must be |
|---|---|
| limit 2.2 s, and 600 ms of stand-still between `connection` and `upgrade` (Astra `gapEarly`) | red |
| the same stand-still, right limit (Astra `gapClean`) | green |
| limit 2.2 s without stand-still, and with 600 ms from 200 ms into the pause | red |
| 600 ms before the acceptance, and 600 ms starting 0, 200, 450 ms into the pause, right limit | green |
| no fault, the whole file | green, three times, two of them on one shared core |

The rule from the rounds before: no fault that an earlier version of the test saw may be lost, and no stand-still that an earlier version survived may turn it red.

Then the whole app suite (jest `--no-cache` for the faults), typecheck, lint.

## Limits

Only your own worktree. Scratch `data/small-bundle/`, made in a command of its own before the first log goes there. Own database `yaarian_smallbundle_test` on 127.0.0.1, dropped at the end by its full name. No heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, no `npx`, no fetch, installs, containers, pull requests, pushes to main or force-pushes. At most four workers. End only your own processes. A dcg block: stop, report code and command (own scratch edits with the edit tool: D-583). Asking for escalated permission is the normal way out of your own sandbox; ask with whole scripts.

One commit for each point, with your trailer; push your branch. Report the full head, the tables, the counts, what you did not run, and a short text for the pull request. Leave the scratch until it is copied; skip `shipctl report`.
