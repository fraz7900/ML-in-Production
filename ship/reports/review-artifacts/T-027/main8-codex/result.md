# CLEAN · Yaarian batch 8 main check

Checked `6db4e3651b56a425ce9ea8e8fc09ce4f3eee63d3` in a detached worktree. The comparison base was `bcc3633a8c4858bb0d69de24da83bdb90e32e82b`.

## 1. Merged changes and worktree

`git rev-parse HEAD`, `git log --first-parent bcc3633a8..HEAD --oneline`, `git diff --name-only bcc3633a8 HEAD`, and `git status --porcelain=v1` each exited 0. The worktree was clean before and after the runs.

| Merge | Commit | Change |
| --- | --- | --- |
| #286 | `228f93a81` | Server implementation for removing a friend without blocking |
| #287 | `fc7f8f26a` | Server race and privacy tests for removing a friend |
| #290 | `e1695d579` | Project map dated 2026-12-31 |
| #291 | `df7ec34ee` | Four server follow-up test points for T-051 and T-027 |
| #288 | `ce82f742f` | Remove a friend from the mobile chat |
| #289 | `6db4e3651` | Ask a removed friend again in the mobile app |

The only `packages/shared/**` change was `projects/yaarian/packages/shared/src/friends.ts` in #286, a contract comment. No lockfile, `package.json`, migration or `.github/**` file changed.

## 2. GitHub jobs

`gh run list --branch main --limit 4` first exited 1 with `error connecting to api.github.com`. The same command with network permission exited 0 and listed the four runs below. For each ID the following command exited 0. The Yaarian run for the pinned commit was initially in progress and returned all-success on the later query.

```bash
gh run view RUN_ID --json headSha,status,conclusion,jobs --jq '{headSha,status,conclusion,jobs:[.jobs[]|{name,status,conclusion}]}'
```

| Run | Commit | Result by job |
| --- | --- | --- |
| `53214727810` | `6db4e3651` | `check (3.11)` success, `check (3.12)` success |
| `53214727780` | `6db4e3651` | `static`, `e2e`, `backend (1)`, `backend (2)`, `backend (3)`, `yaarian` all success |
| `53213721478` | `ce82f742f` | `check (3.11)` success, `check (3.12)` success |
| `53213721374` | `ce82f742f` | `static`, `e2e`, `backend (1)`, `backend (2)`, `backend (3)`, `yaarian` all success |

These are the job results returned by GitHub. Local executions are recorded below.

## 3. Local build and typecheck

Both commands ran from `projects/yaarian` and exited 0. TypeScript passed in all three workspaces.

```bash
flock -w 7000 /tmp/yaarian-tests-b.lock npm run build:shared
flock -w 7000 /tmp/yaarian-tests-b.lock npm run typecheck
```

## 4. App code against the real backend

The integration program ran from `projects/yaarian`, exited 0, and passed seven of seven checks. It ran Fastify on `127.0.0.1:27968` with the assigned PostgreSQL test database and real mobile REST and event clients. The program used the app's removal and request-cache view models. It drove profile reconciliation through the app API responses and cache functions without mounting the React components. Its push callback observed deliveries the backend would hand to a push sender.

```bash
flock -w 7000 /tmp/yaarian-tests-b.lock env -u REDIS_URL DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 DEPLOY_ENV=test YAARIAN_TEST_DATABASE=yaarian_main8_test npx --no-install tsx ../../data/main8/app-server.mts
```

| Check | Observed |
| --- | --- |
| a | Both received the two initial chat messages through the REST client. After A removed B, both old chat reads returned 404, both friend lists were empty and both profile cards were unchanged. B's WebSocket and push callback had received the initial chat notifications and received no removal notification during the observation window. |
| b | A asked B and B accepted. After another removal, B asked A and A accepted. In both cases the two lists held a new friendship, both new chats were empty and both users received 404 on reads of the old chat. The first two old message rows remained stored. |
| c | A's duplicate tap kept the view model in its completed state. A separate client-state retry and an unknown ID each reached the server, returned 204 and settled as done without an error. |
| d | C received identical 204 replies with empty bodies and no content type for the real foreign ID and a nonexistent ID. Both friends' lists were unchanged. |
| e | The app's fetch adapter withheld an actual 204. Both lists and chats already reflected removal, the app said it did not know whether removal succeeded, and retry settled as done. |
| f | Ten simultaneous removal and send attempts all settled without 500s. Removal won all ten and B's sends returned 404. Both clients agreed after every attempt. The local races did not observe the send winning. |
| g | Sending a message and enabling call consent each returned 404 for both users on the removed friendship. |

Cleanup issued `DROP DATABASE IF EXISTS yaarian_main8_test` and verified that the named database was absent. The integration program and report remain in ignored `data/main8/`.

## 5. Focused suites

Mobile command exited 0. Five suites, 127 tests passed and zero skipped.

```bash
flock -w 7000 /tmp/yaarian-tests-b.lock npm run test -w @yaarian/mobile -- --maxWorkers=2 --runTestsByPath __tests__/unfriend.test.ts __tests__/unfriendAskAgain.test.ts __tests__/f5App.test.ts __tests__/f5bApp.test.ts __tests__/f5cApp.test.ts
```

Backend command first exited 1 in the sandbox. All three suite setup hooks failed at `testDatabaseUrl` with `connect EPERM 127.0.0.1:5433`, before any of the 30 tests ran. The identical command rerun alone with loopback permission exited 0. Three suites, 30 tests passed and zero skipped.

```bash
flock -w 7000 /tmp/yaarian-tests-b.lock env -u REDIS_URL DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 DEPLOY_ENV=test YAARIAN_TEST_DATABASE=yaarian_main8_test npm run test -w @yaarian/backend -- --maxWorkers=1 src/safety/unfriend.test.ts src/safety/unfriend-privacy.test.ts src/safety/unfriend-races.test.ts
```

## 6. Scope and reruns

No product failure persisted after the permission retries. The three backend test files were absent at the base, confirmed with `git ls-tree -r --name-only bcc3633a8` for their paths (exit 0, empty output). No pre-batch test run or merge bisection was needed. I did not run full suites, lint, the repository-wide gate or native UI locally. The integration did not exercise rendering or tap handling in `SignedInApp`, `ProfileScreen` or `ChatScreen`, including `ProfileScreen`'s React reconciliation after another user removes a friend. The five original mobile suites ran separately. No production or test files were edited.
