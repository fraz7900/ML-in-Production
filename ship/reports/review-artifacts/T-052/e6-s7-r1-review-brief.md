# Review brief, round 1 (full): T-052 E6, S7, the independent model test of the erasing job (tests only)

You are a fresh reviewer; you did not write this, nor any part of the erasing job.

| Slice | Branch | Head | Base | Added |
|---|---|---|---|---|
| S7a, the model and its table | `agent/T-052-s7a-model` | `0e9d0248a9fdacdbf2e4fc8d9f4d84db9b7071af` | `fc9b9c7d445d7008181e3271a36ba603330179a2` (S6b2b) | 368 |
| S7b, the running world | `agent/T-052-s7b-world` | `ca1491123b0bf147a3dab4b7209977e3bdd6072b` | S7a | 325 |
| S7c, the model test | `agent/T-052-s7c-test` | `8f317125dacd22212631e2e9d3ecb394515c41e1` | S7b | 255 |
| S7d, two worlds | `agent/T-052-s7-worlds` | `d61365fb717f7b038d357f8622817972185dd462` | S7c | 236 |

A verdict for each head. S7a and S7b are helpers: their tests stand in S7c and S7d, so read the four together. No product code changes.

**The goal:** after a deletion, everything the design promises to erase is gone by day 30, never too early; nothing that must stay is touched; and nothing the living see tells a block from a deletion. **What depends on it:** the switch `ERASING=all` is turned on nowhere before this is green and merged. A test that stays green on a wrong job is therefore the worst fault you can find here.

**Read** in the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only): `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, `docs/lessons.md` Part D; under `ship/reports/review-artifacts/T-052/`: `e6-design.md` sections 1 to 6 and the S7 lines of section 8, `e6-s7-brief.md` (what was asked for); then the five files and the change in `src/email-confirmed-at.test.ts`. The author's evidence is in `e6-s7-build/` there: believe none of it before you have seen it yourself. Then the product: `src/safety/erase/`.

## Try to break these
1. **The table of verdicts against design section 6**, every table and column, by your own reading of the design. The author was told not to look at `map.ts`: where the two differ, who is right? What does the table call "keep" that must go, or the reverse?
2. **The model's times** (`H`, `mayGo`, `mayChange`, `due`): each edge against the design. Where does an "either" hide a real fault: too wide a window, too many rows in it, a row that stays "either" for ever?
3. **The watcher.** Does it truly see every COMMIT and every single write of the job? A write through a path it does not wrap (another pool, a client method, a function in SQL, a statement that begins with `WITH`)? A commit whose answer is lost?
4. **Moving time by moving the stored times back.** Which rule of the job would behave otherwise with a real clock? The header names what does not move: is the list complete?
5. **The forced cases** of the brief: does each truly happen in the run with the fixed seed, and is that asserted, or can one silently not happen?
6. **Two worlds.** Does the list of routes come from the running app? Is any answer made alike by the function that replaces ids and times, although a person would see the difference? Is each allowed difference a sentence of the design? Order of lists, counts, limits, headers, timing of 429?
7. **Chance.** One seed runs in CI. Can the run turn red without a fault on a slow computer, at midnight, or beside other tests? How long does it take, and is that acceptable for the 30-minute limit of the checks?
8. **The guard** `email-confirmed-at.test.ts`: the new entry names one JSON file. Does it open the guard for anything else?

**At least eight faults of your own in the product** (`src/safety/erase/`, the end of a pair, the routes), one at a time, that are not in the author's list (the brief's section "Proof" and `e6-s7-build/`): which test turns red, with which message? One that stays green and breaks a promise of the design is a finding; say whether another test in the repository holds it.

Known: practice calls are not covered (switched off); `F-T-052-906` and `940` allow a code naming an account up to 25 hours; F-T-052-1820 has its own test here; findings about the product itself are welcome, class pre-existing or out-of-diff, with the slice they belong to.

Finding ids: Opus F-T-052-2080 to 2099, Astra F-T-052-2100 to 2119. Severity, class and cause tag as in `docs/review-protocol.md`: a BLOCKER names the rule and has a saved reproduction, a MAJOR has a broken criterion or documented behaviour and a reproduction; everything else is MINOR. Name the slice of each finding.

**Run** at S7d's head: the two S7 files, `src/email-confirmed-at.test.ts`, the guard tests that read source or tables, typecheck, lint; the S7 files with three other seeds (`S7_SEED=…`). My own full run at that head is green (4,047 passed, 10 skipped, typecheck and lint ok); do not run the whole suite.

## Work rules
- Only in your own folder: `git status --short` first, then `git switch --detach <head>`. No tracked file changes, no commit, push, fetch, install, container. Untracked files you find are not yours. Build the shared package first (`npm run build -w @yaarian/shared`, from `projects/yaarian`).
- Everything heavy (vitest, typecheck, lint, build, scripts against the database) behind `flock -w 7000 /tmp/yaarian-tests-a.lock`, one at a time; this review uses slot a, not b; never delete the lock file. My own full runs use the same slot: read first, then few grouped runs.
- Vitest from `projects/yaarian/services/backend`: `flock -w 7000 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=<yours> ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src <files>`.
- Database: Opus `yaarian_t052s7o_test`, Astra `yaarian_t052s7a_test` (each with its `_guard_test`), port 5433 only, dropped at the end by full name. Port 5432 is not touched. Scratch at the top of the worktree: Opus `data/t052-s7-o/`, Astra `data/t052-s7-a/`.
- Faults and probes only by a vitest config in the scratch that changes the source while loading, with a mark that proves it was loaded. A red counts only with its assertion.
- No heredoc, no variable in a redirect, no `rm`, `mv`, `sed -i`, no `git checkout` of files, never `npx`, no subagents, no `shipctl`, no `paseo`. A refused command is not tried another way: stop that step and say so. Codex: whole scripts in the scratch that I can read, one at a time.
- Do not read the other reviewer's folder. Read-back in five lines, then go on without waiting. `result.json` as you go: `{"slices":[{"slice":"S7a"|"S7b"|"S7c"|"S7d","head","base","verdict","summary","findings":[{id,severity,class,status,file,line,title,evidence,test,decision}]}]}`; at the end a report of at most 45 lines. Leave the scratch until I have copied it.
