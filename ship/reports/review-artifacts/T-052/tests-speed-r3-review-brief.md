# Review brief: T-052, tests that go red only because the machine is slow, delta after the narrow pass (D-600)

You are a fresh reviewer; you did not write this. **Head** `88f53c446efbec83abc02a35daa4e1631e38379e` on `agent/T-052-tests-speed`. **Delta** from `170d4a30f1fb111efec39d30fe9d11315b234200` (T-052.132, FAIL): one commit, 21 lines, only
`projects/yaarian/services/backend/src/calls-keyed-lockcall.test.ts`. The whole slice's base is main `92439e08e825c68b55fb8ca9a276933ed88931bf`; tests and one test helper only, no product code.
Read (main checkout, read only): `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, `docs/lessons.md` Part D, `tests-speed-fix2-brief.md`, the last round `tests-speed-r2-opus/` (`result.json`, its fault scripts), the builder's
evidence `tests-speed-fix2/`.

**What the test guards:** nobody can tell from the time of an answer what a friend is doing. V's request must not wait for F's. The test throws a try away when the machine was slow; a try thrown away for a wrong reason hides a real leak.

## Decide
1. Are F-T-052-1840 (MAJOR), 1841 and 1842 closed? The rule now: a try is made again only when F's revoke ended with 503 AND (V was quick, or V and an idle request of two other users were both slow).
2. **Is there still a real wait of V for F that passes?** Think of waits that show only on the first request, only sometimes, only for part of the time around `SLOW_MS`, or that slow the other pair as well (a lock on a whole table, a pool that is
   used up, one connection for all). Plant at least three of your own that are not in the tables of the earlier rounds. For what a GET does not do today, say how likely a change would bring it: a fault that nobody could write by accident is not a MAJOR.
3. The builder names one gap: a GET that writes to `call_participants` and waits only the first time. Your judgement of it.
4. The two extra users and their pair: do they change anything the rest of the file measures (counts, connections, times)?
5. The rest of the slice was judged in rounds 1 and 2; look only whether the delta breaks it.

**Run:** the file ten times, typecheck, lint. I run the whole suite. MAJOR needs a saved reproduction and a broken rule or documented behaviour. New ids F-T-052-1860 to 1879; class and cause tag as in `docs/review-protocol.md`.

## Work rules
- Your folder: `git switch --detach 88f53c446efbec83abc02a35daa4e1631e38379e`. Scratch `data/t052-sp-r3/` at the top of the worktree, made in a command of its own first. Own database `yaarian_t052spr3_test` on 5433 (and its `_guard_test`), dropped at
  the end by full name.
- Every vitest run, from `projects/yaarian/services/backend`: `flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052spr3_test
  ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 <file>`. One run at a time; it waits by itself; never delete the lock file; in the background if it may wait long.
- Faults through a config of your own in the scratch that changes the source while loading, with a mark that proves it was loaded; no tracked file changes. A red counts only with its assertion.
- No heredoc, no `sed` or `perl` edits, no variable in a redirect, every log a new file name written out, no loop with log names, no `rm` or `mv`, no `git checkout` of files, never `npx`. A dcg block: stop, report code and command, no other way.
  No fetch, install, container, push or pull request. No `shipctl`, no `paseo`.
- Read-back in five lines, then go on without waiting. At the end: `result.json` in the scratch (head, base = `92439e08e825c68b55fb8ca9a276933ed88931bf`, verdict, summary, findings with id, severity, class, status, file, line, title, evidence, test,
  decision null) and a short report. Leave the scratch until I have copied it.
