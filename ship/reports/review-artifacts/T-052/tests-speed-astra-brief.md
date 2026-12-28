# Review brief (Astra): T-052, tests that go red only because the machine is slow

You are a fresh reviewer; you did not write this. **Head** `88f53c446efbec83abc02a35daa4e1631e38379e` on `agent/T-052-tests-speed`, **base** main `92439e08e825c68b55fb8ca9a276933ed88931bf`. 196 added and 47 removed lines in nine test and helper files, no product code.
Read first (main checkout, read only): `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, `docs/lessons.md` Part D, `tests-speed-brief.md`, `tests-speed-fix2-brief.md`. Three Opus rounds came before you: `tests-speed-r1-opus/`, `tests-speed-r2-opus/`,
`tests-speed-r3-opus/` (each with `result.json` and its fault scripts). Form your own judgement first, then compare with them. Known and in the backlog, no finding again: F-T-052-1843, 1844, 1860, 1861, 1862.

**Why it matters.** A test made patient can become a test that sees nothing. One of these guards a privacy rule (nobody can tell from the time of an answer what a friend is doing); others guard "a decision is never reported wrongly".

## Try to break these
1. For each of the eight tests (`src/staff/{rest,codes,command,k3c1b}.test.ts`, `src/admission.test.ts`, `src/consent-ordering-migration.test.ts`, `src/build.test.ts`, `src/calls-keyed-lockcall.test.ts`): a real fault of the program that the OLD test caught and the NEW one lets
   through, above all in the ones that try again. Is a try thrown away only for the reason that its comment gives?
2. `staff/rest.test.ts`: the half second is gone, the rows read are counted instead. Does the counting see every look of the program? What slow query passes now that failed before?
3. `staff/k3c1b.test.ts`: does the ear hear a second end, an end of the wrong kind, a ring that comes again after the end?
4. Do the longer limits hide a hang? What does a run on GitHub (30 minutes for the whole job) do if a clean-up hangs?
5. The changed helper `test-call-ends.ts`: is every other user of it unchanged in what it proves?
At least four faults of your own that are in none of the earlier tables. `calls-keyed-lockcall.test.ts` has been looked at three times: one or two well-chosen faults there are enough; spend your effort on the other seven.

**Run:** the eight files, the other users of the helper, typecheck, lint. My own full run at this head: 3,827 passed, 10 skipped, no red. MAJOR needs a saved reproduction and a broken rule or documented behaviour; a fault that nobody could write by accident is not a MAJOR.
New ids F-T-052-1780 to 1799; class and cause tag as in `docs/review-protocol.md`.

## Work rules
- Your folder: `git switch --detach 88f53c446efbec83abc02a35daa4e1631e38379e`. Scratch `data/t052-sp-a/` at the top of the worktree, made in a command of its own first. Own database `yaarian_t052spa_test` on 5433 (and its `_guard_test`), dropped at the end by full name.
- Every vitest run, from `projects/yaarian/services/backend`: `flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052spa_test ../../node_modules/.bin/vitest run --no-fsModuleCache
  --maxWorkers 2 <files>`. One run at a time; it waits by itself; never delete the lock file. Scripts outside vitest behind the same lock, with `NODE_ENV=test` and `DEPLOY_ENV=test`.
- Faults through a config of your own in the scratch that changes the source while loading, with a mark that proves it was loaded; no tracked file changes. A red counts only with its assertion.
- No heredoc, no `sed` or `perl` edits, no variable in a redirect, every log a new file name written out in a folder that exists, no loop with log names, no `rm` or `mv`, no `git checkout` of files, never `npx`. A dcg block: stop, report code and command, no other way. No fetch, install,
  container, push or pull request. No `shipctl`, no `paseo`. Asking for escalated permission is the normal way out of your own sandbox; ask with whole scripts that I can read.
- Untracked files that you find are not yours. Read-back in five lines, then go on without waiting. At the end: `result.json` in the scratch (head, base, verdict, summary, findings with id, severity, class, status, file, line, title, evidence, test, decision null) and a short report. Leave the
  scratch until I have copied it.
