# CLEAN · Yaarian main check after #292

Checked main `28ca1819d8e30b372a4bb7fd7beb86134a39e840` against pre-merge commit `6db4e3651b56a425ce9ea8e8fc09ce4f3eee63d3`.

## 1. Merge and worktree

| Command | Exit | Result |
| --- | --- | --- |
| `git rev-parse HEAD` | 0 | Matched the requested main commit |
| `git log --first-parent 6db4e3651..HEAD` | 0 | One commit, the squash merge of #292 |
| `git diff --name-only 6db4e3651..HEAD` | 0 | Eight mobile files, five source and three test files |
| `git status --porcelain=v1` | 0 | Clean at start and after the checks |

The diff contained zero lockfile, `package.json`, migration, `.github/**`, `packages/shared/**`, or server changes.

## 2. GitHub jobs

`gh run list --branch main --limit 4` exited 1 in the sandbox with `error connecting to api.github.com`. The identical command with network permission exited 0 and listed four runs. For each ID, the command below exited 0.

```bash
gh run view RUN_ID --json headSha,status,conclusion,jobs --jq '{headSha,status,conclusion,jobs:[.jobs[]|{name,status,conclusion}]}'
```

| Run | Commit | Jobs |
| --- | --- | --- |
| 53239376609 | `28ca1819d` | `check (3.11)`, `check (3.12)` succeeded |
| 53239376720 | `28ca1819d` | `static`, `e2e`, `backend (1)`, `backend (2)`, `backend (3)`, `yaarian` succeeded |
| 53214727780 | `6db4e3651` | `static`, `e2e`, `backend (1)`, `backend (2)`, `backend (3)`, `yaarian` succeeded |
| 53214727810 | `6db4e3651` | `check (3.11)`, `check (3.12)` succeeded |

On the initial view of run `53239376720` and the first follow-up, `static` and `e2e` had succeeded, the three backend jobs had not finished, and the aggregate `yaarian` job was not yet listed. The final view had already returned success for all six jobs when the orchestrator took over monitoring. Both follow-up commands exited 0. All eight GitHub jobs on the checked commit passed.

## 3. Build and typecheck

Both commands ran from `projects/yaarian`. The shared package built successfully and TypeScript passed in all three workspaces.

| Command | Exit |
| --- | --- |
| `flock -w 7000 /tmp/yaarian-tests-b.lock npm run build:shared` | 0 |
| `flock -w 7000 /tmp/yaarian-tests-b.lock npm run typecheck` | 0 |

## 4. App and server

The approved program ran from `projects/yaarian` and exited 0 with 9/9 checks passed. It used the mobile REST and WebSocket clients, the app’s view models, real Fastify on `127.0.0.1:27989`, and the assigned local PostgreSQL test database. It drove the request cache with the same operations as the profile screen. The focused suites below exercised screen behavior.

```bash
flock -w 7000 /tmp/yaarian-tests-b.lock env -u REDIS_URL DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 DEPLOY_ENV=test YAARIAN_TEST_DATABASE=yaarian_main9_test npx --no-install tsx ../../data/main9/app-server.mts
```

| Point | Observed |
| --- | --- |
| Prior a | Both clients read the two initial messages. After removal, both old chats returned 404, both friend lists were empty, and profile cards were unchanged. The peer received the control chat notifications and received no removal event or push callback during the observation window. |
| Prior b | Requests worked in both directions. Each acceptance created a new friendship with empty chat history. The old chats returned 404 and the two original message rows remained stored. |
| Prior c | A duplicate removal call in the same app state stayed done. A retry with fresh app state and a request for a missing ID both reached the server, returned 204, and settled as done. |
| Prior d | A third account received identical 204 replies with empty bodies and no content type for a friendship it did not belong to and for a missing ID. Both friends’ lists were unchanged. |
| Prior e | The fetch adapter withheld a real 204. The app removal state became unknown. Both clients already saw the friendship gone and the old chat unavailable. The retry settled as done. |
| Prior f | Ten concurrent remove-and-send attempts. One send succeeded and nine returned 404. There were zero 500s and both clients agreed on the final removal each time. |
| Prior g | Both users’ attempts to send a message or enable call consent on the removed friendship returned 404. |
| Added a | B’s pending incoming request caused A’s send to receive HTTP 409. The app cache held `isConflictAsked=true` and A had no outgoing pending request. After B canceled, A sent a real request that B could read, and the cache held `confirmedAsked=true` with `isConflictAsked=false`. |
| Added b | The friendship appeared in the mobile client list before a DELETE whose real 204 was withheld. The next list read was empty before retry. The second DELETE returned 204 and settled as done. |

The program issued `DROP DATABASE IF EXISTS yaarian_main9_test` and verified that the database was absent.

## 5. Focused mobile suites

Ran once from `projects/yaarian`. Exit 0. Three suites passed, 83 tests passed, zero skipped, zero snapshots.

```bash
flock -w 7000 /tmp/yaarian-tests-b.lock npm run test -w @yaarian/mobile -- --maxWorkers=2 --runTestsByPath __tests__/unfriend.test.ts __tests__/unfriendAskAgain.test.ts __tests__/f9ProfileLines.test.ts
```

## 6. Scope

No local check went red, so the isolated and pre-merge reruns did not run. I did not run the full suite, separate backend suites, lint, the repository-wide gate, native builds, or device UI checks locally. The integration used a push callback and did not send real device pushes. Source, tests, and settings were untouched. The program and this report are in ignored `data/main9/`.
