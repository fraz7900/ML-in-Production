# srv4, reviewer O: how to repeat it

Head `118a42a4`, from the worktree root. All times 2026-12-27, EST. One vitest worker at a time, module cache off.
Environment for every vitest run: `env -u DATABASE_URL -u REDIS_URL YAARIAN_DB_TESTS=1 DEPLOY_ENV=test
YAARIAN_TEST_DATABASE=yaarian_srv4o_test TMPDIR=$PWD/data/srv4-o/tmp`, then
`projects/yaarian/node_modules/.bin/vitest run --config data/srv4-o/vitest.config.mjs --no-fsModuleCache --reporter=verbose ...`

| Time | Load (1 min) | What | Result |
|---|---|---|---|
| 01:29:39 | not noted | `node data/srv4-o/compare.mjs` (43 s) | 503,100 forms, 0 lost, 0 doubled |
| 01:30:23 | 6.8 | `index-shutdown`, with `O_WATCH=<log>` for the leak watcher | 6 passed; 571: 6.7 s each |
| 01:31:00 | 5.9 | `src/app.test src/lock-sites.test srv4-o/ready` | 84 passed; backend typecheck beside it: clean |
| 01:31:43 | 5.7 | lint of the five files, then `node data/srv4-o/faults.mjs A1 L1 S1 S2` | lint clean; A1, L1 red; S1, S2 survive |
| 01:32:26 | 7.1 | `taskset -c 14,15` beside three busy loops, `-t "571|582\|silent"` | 4 passed; 571: 8.4 and 8.9 s |
| 01:33:31 | 6.5 | `node data/srv4-o/faults.mjs D1 N1` | D1 red (F-T-051-611); N1 red, note printed |

- `FAULTS.md` was written before `srv4-build/pr-body.md` was read.
- `faults.mjs` plants one change, proves it loaded by a line in the log, and restores the file in a `finally`. D1 and N1
  are conditions, not faults of the repair. `git diff` was empty after each round.
- `compare.mjs` needs `base-lock-sites.ts`, which is `git show b7ad045f:projects/yaarian/services/backend/src/lock-sites.ts`.
- `drop.mts` dropped `yaarian_srv4o_test` by its full name, without FORCE. The next run makes it again.

Not checked: the whole suite, workspace-wide typecheck and lint, a run on GitHub's runner, a real (not simulated) kill error.
