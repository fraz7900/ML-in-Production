# Review brief: T-052 E6, S6b1b (the words of the erasing loop), delta round 2

You are a fresh reviewer; you did not write this. **Head** `9269e00e131e6ed92ce21462e99d5577200d266e` on `agent/T-052-s6b1b-words`. **Delta** from `d86c7b89e8165ce04684ef58d571b1c5d5140e6b` (Opus PASS T-052.131, Astra FAIL T-052.139): two commits, 35 lines, `call-step.ts` and
`loop-all.test.ts` in `projects/yaarian/services/backend/src/safety/erase/`. **Base of the slice**: `cf54e45bb19a4022c61f72b0b3c443285bf66cb0`.
Read (main checkout, read only): `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, `docs/lessons.md` Part D, `e6-s6b-brief.md` (S6b1 point 5), `e6-s6b1b-fix1-brief.md`, the last round `e6-s6b1b-r1-astra/` (`result.json`, `live.txt`).

**The rule:** `erase_late` stands for the calls of a pair 60 hours after its end, unless only a room holds them. `erase_waits_for_room` stands on its own when room work is an hour old. The switch `all` is still refused by this head.

## Decide
1. Is F-T-052-1820 (MAJOR) closed? Run the reviewer's own case (`live.txt`) or the new tests against the old and the new source.
2. Is the condition right for EVERY state a call can have, also a state that a later migration adds, and for NULL? Is a call that a room alone holds still silent (no false alarm)? Can one pair have two calls, one of each sort, and is the word right then?
3. The four states now stand in one place: is that place used by everything in this file that means "over", and is there another list in the erasing code that must agree with it?
4. Do the new tests say what they claim? Plant at least three faults of your own that are not in the builder's table (`e6-s6b1b-fix1-brief.md` names those asked for).
5. Cost: the late question once a minute, before and after the change, on a database with many calls left (at most 20,000 rows).
6. F-T-052-1821 (MINOR) is repaired further up the stack, not here: no finding again.
7. The rest of the slice was judged in round 1: look only whether the delta breaks it.

**Run:** `src/safety/erase`, `src/lock-sites*`, typecheck, lint. I run the whole suite at the top of the stack. MAJOR needs a saved reproduction and a broken rule or documented behaviour. New ids: Opus F-T-052-1960 to 1969, Astra F-T-052-1970 to 1979; class and cause tag as in
`docs/review-protocol.md`.

## Work rules
- Your folder: `git switch --detach 9269e00e131e6ed92ce21462e99d5577200d266e`. Scratch at the top of the worktree, made in a command of its own first: Opus `data/t052-s6bb2-o/`, Astra `data/t052-s6bb2-a/`. Own database on 5433 (Opus `yaarian_t052bb2o_test`, Astra `yaarian_t052bb2a_test`, each
  with its `_guard_test`), dropped at the end by full name.
- Every vitest run, from `projects/yaarian/services/backend`: `flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=<yours> ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 <files>`.
  One run at a time; it waits by itself; never delete the lock file; in the background if it may wait long. Scripts outside vitest behind the same lock, with `NODE_ENV=test` and `DEPLOY_ENV=test`.
- Faults through a config of your own in the scratch that changes the source while loading, with a mark that proves it was loaded; no tracked file changes. A red counts only with its assertion.
- No heredoc, no `sed` or `perl` edits, no variable in a redirect, every log a new file name written out in a folder that exists, no loop with log names, no `rm` or `mv`, no `git checkout` of files, never `npx`. A dcg block: stop, report code and command, no other way. No fetch, install,
  container, push or pull request. No `shipctl`, no `paseo`. Codex: asking for escalated permission is the normal way out of your own sandbox; ask with whole scripts that I can read.
- Untracked files that you find are not yours. Read-back in five lines, then go on without waiting. At the end: `result.json` in the scratch (head, base = `cf54e45bb19a4022c61f72b0b3c443285bf66cb0`, verdict, summary, findings with id, severity, class, status, file, line, title, evidence, test,
  decision null) and a short report. Leave the scratch until I have copied it.
