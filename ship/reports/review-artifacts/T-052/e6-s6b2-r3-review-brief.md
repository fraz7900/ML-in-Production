# Review brief (delta): T-052 E6, S6b2a2 after its narrow pass, and S6b2b round 2

You are a fresh reviewer; you did not write this. Two stacked slices, two verdicts.

| Slice | Branch | Head | Read this delta | Base of the whole slice |
|---|---|---|---|---|
| S6b2a2, the preview `erase dry-run` (after its one narrow pass, D-604) | `agent/T-052-s6b2a-tools` | `c81e1dad3c8651953a1650fff163722338a6f5f9` | from `b3201be1e4d22614830fca660cf3e0a7121f64b7` (73 added) | `45f8d5cd09038dd8a148e9f3f402ddc6dbf783b3` |
| S6b2b, the switch `ERASING=all` and the guide (round 2) | `agent/T-052-s6b2b-switch` | `fc9b9c7d445d7008181e3271a36ba603330179a2` | from `6397e1f3c43fa8886bd5aeda40cc26613b398029` (145 added, the 73 above included) | S6b2a2's head |

**Read** in the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only): `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, `docs/lessons.md` Part D, the fix brief `data/s6b2-narrow-brief.md`, and the findings with their evidence in `ship/reports/review-artifacts/T-052/e6-s6b2-r2-astra/`. What earlier briefs in `ship/reports/review-artifacts/T-052/` call decided stays decided.

The findings: S6b2a2: 2041 (MAJOR), 2042, 2043, 2045. S6b2b: 2040 (MAJOR), 2044. (All `F-T-052-…`.) No product code changed, only two comments, the operator's guide (`services/backend/README.md`) and tests.

## Say for each finding: repaired, or not, and by what proof of yours
1. **2041:** are all sentences on `dry-run`, `now=`, `after_go_on:` and "turns" true against the code (`safety/erase/report.ts`, `loop.ts`)? "At most 500 of a kind and ten seconds": is that so for each kind?
2. **2040:** the guide after a restore. Follow the steps literally on a database of your own that looks restored, with no server running. Does any sentence still lead a person to lose a report that had been marked as kept, or promise that a mode or command deletes nothing when it does? Is the list "What `off` does not stop" complete against `app.ts` and the code it starts?
3. **2042, 2043, 2044:** is each changed test red for its own fault and not by chance? Can one turn red without a fault on a slow computer, or stay green with the fault? `acrossTheHour` tries again up to three times: can that hide a real fault? The hook that is loaded into the started server: does it change anything besides the pace and the one printed line, so that the test no longer speaks about the real program?
4. Anything new broken by the delta. The rest of the slices only where the delta touches it.

At least two faults of your own that are not in the builder's list (`data/s6b2-narrow-brief.md` and the commit messages).

Finding ids: Opus F-T-052-2060 to 2069, Astra F-T-052-2070 to 2079. Severity, class and cause tag as in `docs/review-protocol.md`: a BLOCKER names the rule and has a saved reproduction, a MAJOR has a broken criterion or documented behaviour and a reproduction; everything else is MINOR.

**Run:** at S6b2b's head `src/safety/erase/{report,app-wiring,f6b,f6d}.test.ts` and the tests that read the guide; at S6b2a2's head `report` and `f6d`; typecheck and lint once at S6b2b's head. My own full run at that head is going on; do not run the whole suite.

## Work rules
- Work only in your own folder: `git status --short` first, then `git switch --detach <head>`. Change no tracked file; no commit, no push, no install (dependencies are there; build the shared package first: `npm run build -w @yaarian/shared` from `projects/yaarian`). Files in the folder that are not yours stay.
- Everything heavy (vitest, typecheck, lint, build, a started server) behind `flock -w 7000 /tmp/yaarian-tests-b.lock`, one at a time; never delete the lock file. Never use slot a.
- Vitest from `projects/yaarian/services/backend`: `flock -w 7000 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=<yours> ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src <files>`.
- Your database: Opus `yaarian_t052s6r3o_test`, Astra `yaarian_t052s6r3a_test` (each with its `_guard_test`), on port 5433 only; dropped at the end by full name. Port 5432 is not touched.
- Scratch: Opus `data/t052-s6r3-o/`, Astra `data/t052-s6r3-a/` in your own folder. Faults and probes only by a vitest config in the scratch that changes the source while loading, with a mark that proves it was loaded.
- This is a small difference: few grouped runs, no subagents. Do not read the other reviewer's folder. A refused command is not tried another way: stop that step and say so.
- Codex: put your commands in scripts in the scratch that I can read, and ask for one script at a time.
- Read-back in five lines, then go on without waiting. Write `result.json` as you go: `{"slices":[{"slice":"S6b2a2","head":…,"base":…,"verdict":…,"summary":…,"findings":[{id,severity,class,status,file,line,title,evidence,test,decision}]}, {"slice":"S6b2b", …}]}`. At the end a report of at most 40 lines with one verdict per slice.
