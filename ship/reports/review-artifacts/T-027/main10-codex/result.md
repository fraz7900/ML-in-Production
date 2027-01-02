# CLEAN · Yaarian main check after #293, #295 and #294

Checked `1b201bfaf72a157ed5e19a037f82f034d2eab613` against `28ca1819d8e30b372a4bb7fd7beb86134a39e840`.

## 1. Merge and worktree

| Command | Exit | Result |
| --- | --- | --- |
| `git status` | 0 | Clean, detached at `1b201bfaf`, at the start and after the runs |
| `git rev-parse HEAD` | 0 | Matched the requested main commit |
| `git log --first-parent 28ca1819d..HEAD` | 0 | Three squash merges in order, `6a1a34d25` (#293), `60362b02f` (#295), `1b201bfaf` (#294) |
| `git diff 28ca1819d8e30b372a4bb7fd7beb86134a39e840 HEAD` and `git diff --name-status 28ca1819d..HEAD` | 0 each | 14 changed files |

The npm lockfile changed in #295. The server catalog and its integration test changed in #293. There were zero changes to `package.json`, migrations, `.github/**` or `packages/shared/**`.

## 2. GitHub jobs

`gh run list --branch main --limit 6` exited 1 in the sandbox with `error connecting to api.github.com`. The same command with network permission exited 0 and listed six runs. Job views exited 0 with network permission.

```bash
gh run view RUN_ID --json headSha,status,conclusion,jobs --jq '{headSha,status,conclusion,jobs:[.jobs[]|{name,status,conclusion}]}'
```

| Run | Commit | Jobs |
| --- | --- | --- |
| 53246163568 | `1b201bfaf` | `check (3.11)`, `check (3.12)` succeeded |
| 53246163483 | `1b201bfaf` | `e2e`, `static`, `backend (1)`, `backend (2)`, `backend (3)`, `yaarian` succeeded |
| 53245054260 | `60362b02f` | `check (3.11)`, `check (3.12)` succeeded |
| 53245054305 | `60362b02f` | `e2e`, `static`, `backend (1)`, `backend (2)`, `backend (3)`, `yaarian` succeeded |
| 53242877709 | `6a1a34d25` | `check (3.11)`, `check (3.12)` succeeded |
| 53242877715 | `6a1a34d25` | `e2e`, `static`, `backend (1)`, `backend (2)`, `backend (3)`, `yaarian` succeeded |

The first two views of `53246163483` showed jobs still running. After the local checks, `gh run watch 53246163483 --interval 20 --exit-status` exited 0 and the final view confirmed all six jobs had passed. The three commits had 24 of 24 jobs pass combined, including 8 of 8 on the requested head.

## 3. Installed packages, build and typecheck

Commands here and below ran from `projects/yaarian/`. Inside the sandbox `heavy-run` reported no reachable user service manager and marked the processes without setting a memory limit.

| Command | Exit | Result |
| --- | --- | --- |
| `npm ls ws --all` | 0 | Only `8.23.4` and `7.5.16`. Fastify's WebSocket plugin resolved to `8.23.4`. |
| `flock -w 7000 /tmp/yaarian-tests-b.lock heavy-run npm run build:shared` | 0 | Shared package built |
| `flock -w 7000 /tmp/yaarian-tests-b.lock heavy-run npm run typecheck` | 0 | All three workspaces passed |

## 4. App and server

The scratch copy of the prior program used the app REST client, app WebSocket client and view models against real Fastify on `127.0.0.1:27960` and local PostgreSQL. It exited 0 with **11 of 11 checks passed**. The program verified that `yaarian_main10_test` was absent after dropping it by name.

```bash
flock -w 7000 /tmp/yaarian-tests-b.lock env -u REDIS_URL DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 DEPLOY_ENV=test YAARIAN_TEST_DATABASE=yaarian_main10_test npx --no-install tsx ../../data/main10/app-server.mts
```

| Point | Observed |
| --- | --- |
| Prior a | Both clients read the two original messages. After removal, both old chats returned 404, both friend lists were empty and the profile cards were unchanged. The peer received the positive-control chat event and push callback. Removal produced zero peer events or callbacks in the 500 ms observation window. |
| Prior b | New requests worked in both directions. Each created a new friendship with empty chat history. Both old chats stayed at 404 and both original message rows remained stored. |
| Prior c | A duplicate removal within the same app state stayed done. A retry with fresh app state and a removal for a missing ID each reached the server, returned an empty 204 and settled as done. |
| Prior d | A third account got identical 204 responses with empty bodies and absent content type for a foreign friendship ID and a missing ID. Both friends' lists stayed the same. |
| Prior e | The fetch adapter withheld a real 204. The removal view model reported an unknown outcome. Both clients already saw the friendship gone and old chat unavailable. Retrying settled as done. |
| Prior f | In ten concurrent remove-and-send attempts, removal won all ten, all sends returned 404, and both clients agreed on the final state each time. There were zero 500 responses. |
| Prior g | Sending and enabling call consent on the removed friendship returned 404 for both accounts. |
| Prior h | A pending incoming request produced a real 409 and the app cache marked the conflict. There was no outgoing pending request. After cancellation, an actual outgoing request was readable by its recipient and the app cache marked the send confirmed and cleared the conflict. |
| Prior i | Before the lost reply, the friendship was listed. After withholding a real 204, the list was empty before retry. A second 204 settled the removal as done. |
| Added a | The mobile client saw `zh` in the catalog and saved it. A second account read it on the card and found the person by filtering on `zh`. The app named it `Chinese (Mandarin)`. The server returned HTTP 400 `invalid_request` for `zz` on both profile write and discovery. The saved profile stayed intact. |
| Added b | Two original app sockets stayed open through 20 sends in each direction, started in ten batches of four simultaneous sends. Each socket received all 40 messages exactly once by ID with the same contents as the send replies. The two REST histories matched in contents and order. |

## 5. Focused tests

```bash
flock -w 7000 /tmp/yaarian-tests-b.lock heavy-run npx jest --config apps/mobile/package.json --maxWorkers=2 --runTestsByPath apps/mobile/__tests__/unfriend.test.ts apps/mobile/__tests__/loaderStore.test.ts apps/mobile/__tests__/lookPeople.test.ts apps/mobile/__tests__/practiceTexts.test.ts
```

Exit 0. Four mobile suites passed, 99 tests passed, zero skipped, zero snapshots.

```bash
flock -w 7000 /tmp/yaarian-tests-b.lock env -u REDIS_URL DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 DEPLOY_ENV=test YAARIAN_TEST_DATABASE=yaarian_main10_test heavy-run npx vitest run --root services/backend --maxWorkers=2 src/backend.test.ts src/delivery.test.ts
```

The sandboxed invocation exited 1. The 10 delivery tests passed, and all 87 backend integration tests were skipped after the suite setup reported `connect EPERM 127.0.0.1:5433` at the PostgreSQL connection in `testDatabaseUrl`. The identical command with loopback permission exited 0. Both suites passed, all 97 tests passed, zero skipped.

## 6. Scope

The backend rerun with loopback permission resolved the sandbox connection failure. No product failure required an isolated or pre-merge rerun. The full local suite, repo-wide gate, native builds, device UI and delivery of real device pushes were outside the requested runs. The program used a push callback for its positive control. The scratch program and report are in ignored `data/main10/`.
