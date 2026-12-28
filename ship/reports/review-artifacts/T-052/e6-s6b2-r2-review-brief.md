# Review brief: T-052 E6, S6b2a2 (`erase dry-run`) and S6b2b (the switch `ERASING=all`)

You are a fresh reviewer; you did not write this. My message says which parts are yours. One verdict for each head.

| Part | Branch | Head | Base |
|---|---|---|---|
| 1. S6b2a2 | `agent/T-052-s6b2a-tools` | `b3201be1e4d22614830fca660cf3e0a7121f64b7` | `45f8d5cd09038dd8a148e9f3f402ddc6dbf783b3` (S6b2a1, both reviews PASS) |
| 2. S6b2b | `agent/T-052-s6b2b-switch` | `6397e1f3c43fa8886bd5aeda40cc26613b398029` | the head of part 1 |

**Read first** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, `docs/lessons.md` Part D; under `ship/reports/review-artifacts/T-052/`: `e6-design.md` sections 5, 6 and 8, `e6-s6b2a-fix1-brief.md` (what the repair had to do), the results of the earlier rounds named below, and last the builder's text `e6-s6b2-build/pr-s6b2.md`.

**What it is.** From part 2 on, a server with `ERASING=all` erases for good, by itself, everything that is due: friend requests, chats, consents and calls of ended pairs, profiles, bare friendships, the last stamp. `erase dry-run` (part 1) is what a person reads before setting it. Every single step has passed its reviews. This is the last look before data goes that nobody can bring back.

## Part 1, S6b2a2 (delta, round 2)
Earlier: head `af0d20de982cf93dc2b99a358b2e6407258f94c0`, Astra FAIL T-052.141 (`e6-s6b2a-r1-astra/`), Opus PASS T-052.145 (`e6-s6b2a-r1-opus/`). Your delta: the join with S6b2a1 (`c3ad55674889d318ce11ff62592945231d79d81c`) and the commits after it: `git diff c3ad55674889d318ce11ff62592945231d79d81c b3201be1e4d22614830fca660cf3e0a7121f64b7`.
1. Are these closed, each with a test that turns red without the repair: F-T-052-1921 (nothing is foretold while the loop waits for the clock), 1922 with 1882 (held or live calls are not counted as going, and are said), 1923 (one time for the place of the line and all counts), 1883, 1884, 2000 (six parts of `check`), 2010 (the cut test finds only its own connection)?
2. **The promise against the deed:** in random worlds (`check-worlds.check.ts` of `e6-s6b2a-r1-opus/`, copied into your scratch; `HELD=young LIVE=1` and without), is what `dry-run` says kind by kind what the loop's next turn in the mode `all` really erases? Also when a turn stops in the middle, with the line a little behind, exactly at 24 hours behind or ahead, and after `go-on --yes`. A number too high frightens, a number too low deceives: both count.
3. Does `dry-run` change nothing, print no id, and keep to its 60 seconds also with about 20,000 rows? Its first count is read in a statement of its own ahead of the others: can that make two numbers disagree?
4. The default argument `line = …` in the shared SQL pieces of `ended.ts`, `all-queues.ts` and `call-step.ts`: does the loop itself ask exactly what it asked before?
5. `f6d.test.ts` 750: only the setup changed; does it still prove the 48-hour guard?

## Part 2, S6b2b
Opus: delta, round 2. Earlier head `fffd8936ccfd2e6a25210a22e40f954fec0e00cf`, Opus PASS T-052.138 (`e6-s6b2b-r1-opus/`, MINOR 1900 to 1903). Look at the joins and what came after; then questions 1, 3 and 6 once more at this head, because the steps under it changed.
**Astra: this is your family's first and full review of this slice:** all questions.
1. **The whole chain with the real server** (`src/index.ts`, `ERASING=all`), in a world with living and ended people side by side: does anything of a person who is still there go, or anything of a pair that ended only a day ago? Does everything go that must? What is left of a deleted account at the end, table by table, against the design?
2. **The setting:** any other value, an empty one, capitals, spaces, missing in production and in development. `off` and `chats` do exactly what they did. Can `all` be on by accident?
3. **The README** as the only guide of a person who has never seen this: is every sentence true of the code at this head? Is there anything they must do or know before setting `all` that it does not say? The restore steps say themselves that they were not tried; that is no finding. The `docker run` line was not tried either: check it by reading only, start no container.
4. **The stop** (F-T-052-1800): how long can `close()` take at most, at any moment, and does the server's end wait for it?
5. **The new tests:** does each hold what its name says, with a fault different from the builder's? Can one be red for a right program on a slow machine?
6. At least six faults of your own for the parts you review that are not in the builder's list (`e6-s6b2-build/`).

**Run:** `src/safety/erase`, `src/config*.test.ts`, `src/lock-sites*.test.ts`, `src/logging*.test.ts`, the tests that read the README, typecheck, lint. My own full run of the whole suite at the top is going on.

**Findings:** Opus F-T-052-2020 to 2039, Astra F-T-052-2040 to 2059. Severity, class and cause tag as in `docs/review-protocol.md`: a BLOCKER names the rule and has a saved reproduction, a MAJOR has a broken criterion or documented behaviour and a saved reproduction. Say for each in which part it lies.

## Work rules
- Your folder: `git switch --detach 6397e1f3c43fa8886bd5aeda40cc26613b398029` (part 1 alone: its own head). Scratch at the top of the worktree, made in a command of its own first: Opus `data/t052-s6b2r2-o/`, Astra `data/t052-s6b2r2-a/`. Own database on 5433: Opus `yaarian_t052sw2o_test`, Astra `yaarian_t052sw2a_test` (each with its `_guard_test`), dropped at the end by full name.
- Every vitest run, from `projects/yaarian/services/backend`, as a command of its own that begins with: `flock -w 1500 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=<yours> ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 <files>`. One run at a time; it waits by itself; never delete the lock file; in the background if it may wait long. Scripts outside vitest, also the real server, behind the same lock, with `NODE_ENV=test` and `DEPLOY_ENV=test` (the server: `development`), on your own database only. `npm run typecheck` and `npm run lint` are commands of their own, never in one line with a database address.
- Faults through a config of your own in the scratch that changes the source while loading, with a mark that proves it was loaded; no tracked file changes. A red counts only with its assertion.
- No heredoc, no `sed` or `perl` edits, no variable in a redirect, every log a new file name written out in a folder that exists, no loop with log names, no `rm` or `mv`, no `git checkout` of files, never `npx`. A dcg block or a refused permission: stop that step, report code and command, no other way. No fetch, install, container, push or pull request. No `shipctl`, no `paseo`. Codex: asking for escalated permission is the normal way out of your own sandbox; ask with whole scripts that I can read.
- Untracked files that you find are not yours. Read-back in five lines, then go on without waiting. At the end: `result.json` in the scratch (for each part: head, base, verdict, summary; findings with id, part, severity, class, status, file, line, title, evidence, test, decision null) and a report of at most 60 lines. Leave the scratch until I have copied it.
