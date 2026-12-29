# Review brief (delta): T-052 E6, S6b2a2 and S6b2b after their last text correction (D-606)

You are a fresh reviewer; you did not write this. Two stacked slices, two verdicts, a small difference.

| Slice | Branch | Head | Read this delta | Base of the whole slice |
|---|---|---|---|---|
| S6b2a2, the preview `erase dry-run` | `agent/T-052-s6b2a-tools` | `7f1b906194012d1873944ff05f37270638202ff1` | from `c81e1dad3c8651953a1650fff163722338a6f5f9` (33 added) | `45f8d5cd09038dd8a148e9f3f402ddc6dbf783b3` |
| S6b2b, the switch `ERASING=all` and the guide | `agent/T-052-s6b2b-switch` | `30e92209deaf946618467f1f2de5459d41da76e3` | from `fc9b9c7d445d7008181e3271a36ba603330179a2` (34 added, the 33 above included) | S6b2a2's head |

**Read** in the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only): `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, `docs/lessons.md` Part D, the brief of the correction `data/s6b2-last-text-brief.md`, and the findings with their evidence in `ship/reports/review-artifacts/T-052/e6-s6b2-r3-astra/` and `e6-s6b2-r3-opus/`. What earlier briefs in `ship/reports/review-artifacts/T-052/` and `ship/decisions.md` call decided stays decided. No product code changed: the guide (`services/backend/README.md`) and `src/safety/erase/report.test.ts` only.

## Say for each finding: repaired, or not, and by what proof of yours
1. **2070 (MAJOR; 2060 is the same).** Is every sentence of the guide about a turn, a minute, 500 or ten seconds true now, against `loop.ts`, `queue.ts`, `all-queues.ts` and the steps? Measure one turn with one pair that has more than 500 messages and more than 500 calls, and say which sentence describes what you see. Is there still a promise of a number of rows or of a fixed end anywhere?
2. **2072.** Step 3 of the restore: true for a backup of 12 hours, of 30 hours, of 5 days, for a line that has been moved already, and for a clock that is behind the line?
3. **2042.** `acrossTheHour`: one time from the database for the rows and the limits. Red without a fault for a pause at any place (before the seeding, after it, before the lock, before the look)? What if all three tries start late?
4. **2071.** Every run's counts must agree with each other. Can a correct report fail this, for instance when the statement itself begins on the hour? Can a wrong report still get through? The first test now lets all four counts come to their hour together, where before the request came a second later: is anything held no longer? `query_start` in place of the time of the look: is it the time that the statement judges by?
5. Anything new broken by the delta. The rest of the slices only where the delta touches it.

At least two faults of your own.

Known and not in this correction: F-T-052-2061 (the staff command lists open reports only) goes to a later slice.

Finding ids: Opus F-T-052-2120 to 2129, Astra F-T-052-2130 to 2139. Severity, class and cause tag as in `docs/review-protocol.md`: a BLOCKER names the rule and has a saved reproduction, a MAJOR has a broken criterion or documented behaviour and a reproduction; everything else is MINOR.

**Run:** at S6b2b's head `src/safety/erase/report.test.ts` and the tests that read the guide, typecheck and lint once; at S6b2a2's head `report.test.ts`. My own full run at S6b2b's head is going on; do not run the whole suite.

## Work rules
- Work only in your own folder: `git status --short` first, then `git switch --detach <head>`. Change no tracked file; no commit, no push, no fetch, no install (dependencies are there; build the shared package first: `npm run build -w @yaarian/shared` from `projects/yaarian`). Files in the folder that are not yours stay.
- Everything heavy (vitest, typecheck, lint, build, a started server) behind `flock -w 7000 /tmp/yaarian-tests-b.lock`, one at a time; never delete the lock file. Never use slot a.
- Vitest from `projects/yaarian/services/backend`: `flock -w 7000 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=<yours> ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src <files>`.
- Your database: Opus `yaarian_t052s6r4o_test`, Astra `yaarian_t052s6r4a_test` (each with its `_guard_test`), on port 5433 only; dropped at the end by full name. Port 5432 is not touched.
- Scratch at the top of your worktree: Opus `data/t052-s6r4-o/`, Astra `data/t052-s6r4-a/`. Faults and probes only by a vitest config in the scratch that changes the source while loading, with a mark that proves it was loaded.
- Few grouped runs, no subagents, no heredoc, no variable in a redirect, no `rm`, `mv`, `sed -i`, no `git checkout` of files, never `npx`, no `shipctl`, no `paseo`. Do not read the other reviewer's folder. A refused command is not tried another way: stop that step and say so.
- Codex: put your commands in whole scripts in the scratch that I can read, one script at a time; do not clean the scratch yourself, I copy it first.
- Read-back in five lines, then go on without waiting. Write `result.json` as you go: `{"slices":[{"slice":"S6b2a2","head":…,"base":…,"verdict":…,"summary":…,"findings":[{id,severity,class,status,file,line,title,evidence,test,decision}]}, {"slice":"S6b2b", …}]}` (base = base of the whole slice; status `open` or `fixed`). At the end a report of at most 40 lines with one verdict per slice.
