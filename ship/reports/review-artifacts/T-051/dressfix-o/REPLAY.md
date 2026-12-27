# T-051 dress fixes, Opus review (O), 2026-12-27

**PASS** at `faa74ed440f68e16ea6e5947b8979b98abc948d1`, base `2657a48ed68b3435ad5866e65c234d55a1ecb6da`.
701 to 707 fixed. One new MINOR: F-T-051-740 (README step 1). Findings: `t051.json`.

## Run

From `projects/yaarian`, Node 24.21.0, npm 11.19.0:

1. `npm ci`, once: exit 0, no tracked file changed (`npm-ci.log`).
2. `npm run build -w @yaarian/backend`: exit 0 (`build.log`).
3. `node ../../data/dressfix-o/setup.cjs`: Redis 10 held 0 keys; created `yaarian_dressfixo_run` with 0 tables; wrote the
   settings file from the README's own block, with my database, Redis number and ports (26851, 26852).
4. The new test file through `fault.config.mjs`, which changes `friends.ts` in memory only. For each FAULT:

```sh
YAARIAN_TEST_DATABASE=yaarian_dressfixo_test FAULT=none npm test -w @yaarian/backend -- --no-fsModuleCache --maxWorkers=1 --config "$PWD/../../data/dressfix-o/fault.config.mjs" --root "$PWD/services/backend" src/voice-question-off.test.ts
```

| FAULT | Result | First sign |
| --- | --- | --- |
| `none` | 4 passed | |
| `omitted` | 2 failed, 2 passed | 201 instead of 400 |
| `inverted` | 3 failed, 1 passed | 201 instead of 400, and 400 instead of 201 with calls on |
| `before404` | 1 failed, 3 passed | 400 instead of 404 |
| `after409` | 1 failed, 3 passed | 409 instead of 400 |
| `every_question` | 2 failed, 2 passed | 400 instead of 201 for an ordinary question |

Each log holds `fault_loaded=<name>`. The faults ran at most two at a time.

## Not run

- **README steps 4 and 5 and the staff commands: `/readyz`, `erase check`, the staff command's first page.** dcg blocked the
  command below before any of it ran: rule `heredoc.posix:inline-launcher-unverified`, code `164432`, not used. The
  orchestrator decided that these checks are not run another way.

```sh
cd services/backend; F=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/dressfix-o/server.env
cat ../../../../data/dressfix-o/server.log; curl -fsS -w ' %{http_code}\n' http://127.0.0.1:26851/readyz; node --env-file=$F dist/safety/erase/main.js check; echo "erase exit $?"
for cmd in "node --env-file=$F dist/staff/main.js" "node --import tsx src/staff/main.ts" "node dist/staff/main.js"; do echo "== $cmd"; (sleep 4; printf '\003') | STAFF_NAME=s1 timeout 20 script -qec "stty cols 160 rows 60; $cmd" /dev/null | cat -v | cut -c1-200; done; cd ../..
```

  Instead I judged steps 4 and 5 by reading `src/index.ts`, `src/safety/erase/main.ts` and `src/staff/main.ts` and `menu.ts`,
  and the rehearsal's `dress-s/REPLAY.md` and `trace.log` lines 1 to 15 at `c8700cfa`. Between that commit and this head the
  non-test files changed under `projects/yaarian` are `staff/{decisions,menu,read}.ts`, `friends.ts` and the README.
- The server was started with the step 4 command and later ended with exit 0 on SIGTERM. Its readiness was never checked and
  its log was not read, so this is no evidence for step 4.
- The friends, staff and erasing tests, lock scan, typecheck, lint and end-to-end scripts: the orchestrator's.
- No voice request against the built server; the tests cover it through the app in process.

## What I had to guess

Step 1: the command that creates a database, that PostgreSQL and Redis must run already, and the user and password. I took
the last two from `infra/docker-compose.yml`. This is F-T-051-740.

## Cleaning up

Server ended by its process id. `cleanup.cjs` lists Redis 10 (it deletes nothing) and drops the two databases by full name.
The scratch stays until the orchestrator has copied it. Leave out `server.env`: it holds the local password and made-up
secrets.
