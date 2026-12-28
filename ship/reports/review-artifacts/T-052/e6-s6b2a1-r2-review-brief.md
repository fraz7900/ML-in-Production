# Review brief: T-052 E6, S6b2a1 (`erase check`), delta round 2

You are a fresh reviewer; you did not write this. **Head** `45f8d5cd09038dd8a148e9f3f402ddc6dbf783b3` on `agent/T-052-s6b2a1-check`. **Base of the slice**: `9269e00e131e6ed92ce21462e99d5577200d266e` (S6b1b, both reviews PASS).
Round 1 judged the old head `b7d0d66ec7c6ad292fa78cd928a2508dcffe0c14` (Astra PASS T-052.140, Opus PASS T-052.144, only MINOR findings). Since then: a join with the repaired S6b1b (`f3e5b051c6dc6e2f1b2d450e6cad6da7723a2261`) and ten commits, 201 added and 60 removed lines:
`git diff f3e5b051c6dc6e2f1b2d450e6cad6da7723a2261 45f8d5cd09038dd8a148e9f3f402ddc6dbf783b3`. **Your delta is the join plus these commits.**
Read (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, `docs/lessons.md` Part D, and under `ship/reports/review-artifacts/T-052/`: `e6-s6b2a-fix1-brief.md` (section "In S6b2a1" and points 11, 12, 15), `e6-design.md` section 5, the round-1 folders
`e6-s6b2a-r1-astra/` and `e6-s6b2a-r1-opus/`.

**What it is:** `erase check` is a read-only command for staff: what is due, late or waiting in the erasing job. It prints no id and no word of a person. The mode `all` of the server is still refused at this head. `dry-run` is the next slice (S6b2a2) and is judged there, with its open findings 1921 to 1923.

## Decide
1. Are these closed, each with a test that turns red without the repair: F-T-052-1820 in the report (a live call that a room holds is late; a finished one is not), 1880/1920 (every number in `due=` and `oldest_hours=`), 1881 (a connection cut while it reads: exit 1, `erase_failed`, nothing else on stderr), 1924 (everything in one report judged at one database time), 1960?
2. **One time:** the report is now one SQL statement with `statement_timestamp()`. Is there still a count, an age or the clock question that is judged at another time or by the computer's own clock? `lateChatSql` and `oldHashCountSql` in `ended.ts` changed from `clock_timestamp()` to `statement_timestamp()`: does anything else use them, above all inside a long transaction or a loop, where the two differ?
3. **One rule:** the late call question stands once (`callNotExcusedSql` in `call-step.ts`) and serves the loop and the report. Is it right for every state of a call, for NULL and for two calls of one pair, in both places?
4. **The command against the loop:** in random worlds (`check-worlds.check.ts` of round 1, with `HELD=young LIVE=1`; copy it into your scratch) does `check` say late exactly when the loop says `erase_late`?
5. `SET LOCAL jit = off`: does it stay inside the report's transaction? What does the report cost at about 20,000 rows, inside its time limit?
6. The listener on the pool in `main.ts`: can it hide a real fault, or end the command with exit 0?
7. The join: does it hold exactly both parents, with nothing lost?
8. At least five planted faults of your own that are not in the builder's list ("Faults to plant" in the brief).
9. Size: the slice is now about 540 added lines against its base, 300 of them tests, because the repairs came on top. I know that this is above the 400; say only if you think that something in it does not belong there.

**Run:** `src/safety/erase`, `src/lock-sites*`, typecheck, lint. I run the whole suite at the top of the stack. MAJOR needs a saved reproduction and a broken rule or documented behaviour. New ids: Opus F-T-052-2000 to 2009, Astra F-T-052-2010 to 2019; class and cause tag as in `docs/review-protocol.md`.

## Work rules
- Your folder: `git switch --detach 45f8d5cd09038dd8a148e9f3f402ddc6dbf783b3`. Scratch at the top of the worktree, made in a command of its own first: Opus `data/t052-s6b2a1r2-o/`, Astra `data/t052-s6b2a1r2-a/`. Own database on 5433 (Opus `yaarian_t052ck2o_test`, Astra `yaarian_t052ck2a_test`, each with its `_guard_test`), dropped at the end by full name.
- Every vitest run, from `projects/yaarian/services/backend`: `flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=<yours> ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 <files>`.
  One run at a time; it waits by itself; never delete the lock file; in the background if it may wait long. Scripts outside vitest behind the same lock, with `NODE_ENV=test` and `DEPLOY_ENV=test`.
- A command line that begins with `npm` must not contain an address (`://`): typecheck and lint are commands of their own.
- Faults through a config of your own in the scratch that changes the source while loading, with a mark that proves it was loaded; no tracked file changes. A red counts only with its assertion.
- No heredoc, no `sed` or `perl` edits, no variable in a redirect, every log a new file name written out in a folder that exists, no loop with log names, no `rm` or `mv`, no `git checkout` of files, never `npx`. A dcg block or a refused permission: stop, report code and command, no other way. No fetch, install, container, push or pull request. No `shipctl`, no `paseo`. Codex: asking for escalated permission is the normal way out of your own sandbox; ask with whole scripts that I can read.
- Untracked files that you find are not yours (`projects/yaarian/scripts/zz-debug.test.ts` is an old leftover). Read-back in five lines, then go on without waiting. At the end: `result.json` in the scratch (head, base = `9269e00e131e6ed92ce21462e99d5577200d266e`, verdict, summary, findings with id, severity, class, status, file, line, title, evidence, test, decision null) and a short report. Leave the scratch until I have copied it.
