# Short review (delta): T-052 slow tests, the last narrow pass (D-601)

You are a fresh reviewer; you did not write this. **Head** `52e3ef6bd987294936ff94c85b63018de0376341` on `agent/T-052-tests-speed`; the pass is `88f53c446efbec83abc02a35daa4e1631e38379e..52e3ef6b`, 31 added and 11 removed lines in `src/staff/rest.test.ts` and `src/staff/codes.test.ts`. The whole slice stands on main `92439e08e825c68b55fb8ca9a276933ed88931bf` (tests and helpers only).

Read first, in the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only): `PROJECT.md`, `docs/review-protocol.md`, `docs/lessons.md` Part D, and under `ship/reports/review-artifacts/T-052/`: `tests-speed-fix3-brief.md` and `tests-speed-r3-astra/report.md` with its `result.json`.

## Questions
1. **F-T-052-1780 (MAJOR):** closed? `rest.test.ts` now counts every step of the plan. Plant the fault of the last review again (`tests-speed-r3-astra/count.mjs`) and at least two ways of your own to do the work for all 800 people instead of the ten shown, written as a person could write them by accident. Does each turn red with an assertion? Is the unchanged query green with room to spare?
2. Does the new small case hold the counter, so that a counter put back to the old form is red?
3. **F-T-052-1781 (MINOR):** closed? The clean-up time of that test; and does the test still prove what its name says (the answer `unsure`, no code told) now that the connection is thrown away?
4. Does anything that the earlier version of these two files caught pass now?

The seven other files have been reviewed at 88f53c44 and are unchanged: not your subject. Known and in the backlog, no finding again: F-T-052-1843, 1844, 1860, 1861, 1862. Known limit, told by the author: work done inside ONE expression (for example searching a long array for each person) is not counted by the plan. Judge whether that matters, by the rule: a MAJOR needs a saved reproduction and a broken rule or documented behaviour, and must be something that a person could write by accident.

Finding ids: Opus F-T-052-1980 to 1989, Astra F-T-052-1990 to 1999. Class and cause tag as in `docs/review-protocol.md`. My own full run at this head is going on; you need not run the whole suite.

## Run
Both files, `src/staff` once, typecheck, lint, and your faults. Not more.

## Work rules
- Your folder: `git switch --detach 52e3ef6bd987294936ff94c85b63018de0376341`. Scratch at the top of the worktree, made in a command of its own first: Opus `data/t052-sq-o/`, Astra `data/t052-sq-a/`. Own database on 5433: Opus `yaarian_t052sqo_test`, Astra `yaarian_t052sqa_test` (each with its `_guard_test`), dropped at the end by full name.
- Every vitest run, from `projects/yaarian/services/backend`: `flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=<yours> ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 <files>`. One run at a time; it waits by itself (my full run holds the lock for about 8 minutes at the start: read meanwhile); never delete the lock file. Scripts outside vitest behind the same lock, with `NODE_ENV=test` and `DEPLOY_ENV=test`.
- Faults through a config of your own in the scratch that changes the source while loading, with a mark that proves it was loaded; no tracked file changes. A red counts only with its assertion.
- No heredoc, no `sed` or `perl` edits, no variable in a redirect, every log a new file name written out in a folder that exists, no loop with log names, no `rm` or `mv`, no `git checkout` of files, never `npx`. A dcg block: stop, report code and command, no other way. No fetch, install, container, push or pull request. No `shipctl`, no `paseo`. Codex: asking for escalated permission is the normal way out of your own sandbox; ask with whole scripts that I can read.
- Untracked files that you find are not yours. Read-back in five lines, then go on without waiting. At the end: `result.json` in the scratch (head, base = 88f53c44…, verdict, summary, findings with id, severity, class, status, file, line, title, evidence, test, decision null) and a report of at most 40 lines. Leave the scratch until I have copied it.
