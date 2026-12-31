# CLEAN · Yaarian batch 7 · D-628

Checked detached HEAD `bcc3633a8c4858bb0d69de24da83bdb90e32e82b` in the assigned worktree. Before batch 7 was `376914760194a32fe97be0fbc382c8ca44a74008`.

## 1. Scope

`git log --first-parent 376914760..HEAD`, `git diff --name-only 376914760..HEAD` and `git status` exited 0. Clean start. Six squash merges in order, 15 paths overall. No lockfile, package.json, migration, .github or packages/shared change.

| PR | Commit | T-051 change |
|---|---|---|
| #282 | e5edc854b | H6 deploy, back and status |
| #281 | f4cda0fa4 | H16 held port and stalled erasing alarm |
| #283 | f0f18f8ad | H17 version command fixes |
| #280 | 4cc65fc9f | H3b front door and local try-out |
| #284 | 75b8bdec9 | H14 running guide |
| #285 | bcc3633a8 | H18 remaining server notes |

## 2. GitHub

`gh run list --branch main --limit 4` exited 1 in the sandbox (could not connect to api.github.com), then 0 with network access. It showed #285 check successful and yaarian in progress, plus both #284 workflows successful. `gh run view <id> --json headSha,conclusion,jobs --jq '{headSha,conclusion,jobs:[.jobs[]|{name,status,conclusion}]}'` exited 0 for each run on the exact HEAD. All 8 jobs succeeded.

- 52902334604 — check (3.11), check (3.12).
- 52902334586 — backend (1), backend (2), backend (3), static, e2e, yaarian.

## 3. Local checks

From `projects/yaarian`, Node v24.21.0. Each build, check and test here and below ran individually under `flock -w 7000 /tmp/yaarian-tests-b.lock`.

| Command | Exit | Observed |
|---|---:|---|
| `npm run build:shared` | 0 | shared built |
| `npm run build -w @yaarian/backend` | 0 | shared and backend compiled |
| `npx --no-install tsc --noEmit -p scripts/tsconfig.json` | 0 | no diagnostics |
| `npx --no-install eslint scripts infra` | 2, 2 | ESLint 10.17.0 ignored all files under infra. Same exit 2 in the comparison already launched before the correction, using git archive of pre-batch scripts, infra and config with the same node_modules. Superseded by the corrected command below. |
| `npx --no-install eslint scripts` | 0 | no diagnostics |
| `npx --no-install tsx scripts/look.test.ts` | 1, 0 | sandbox EPERM listening on the tsx IPC pipe before any tests. With socket access 16/16 passed, 0 skipped, 209.3 s |
| `npx --no-install tsx scripts/server-command.test.ts` | 0 | 134/134 passed across 3 suites, 0 skipped, 176.6 s |
| `npx --no-install tsx scripts/server-logs-search.test.ts` | 0 | 6/6 passed, 0 skipped |
| `bash -n infra/server/look.sh` | 0 | syntax passed |
| `bash -n infra/server/yaarian.sh` | 0 | syntax passed |

Total 156/156 tests, no skips. The three tsx tests ran with socket access. No settings or tests changed to obtain a pass.

## 4. Images

`python3 ../../data/main7/images.py` exited 0. With `docker run --rm --pull never --network none --read-only --entrypoint tar yaarian-backend:t051-h9a -C /app/services/backend -cf - migrations`, compared every filename and byte against services/backend/migrations. 46/46 identical. The generated Dockerfile uses that base and one `COPY dist /app/services/backend/dist`. Each `docker build --network none --pull=false --label org.opencontainers.image.revision=<revision> -f ../../data/main7/Dockerfile -t yaarian-backend:<tag> services/backend` and corresponding image inspect exited 0 (paths expanded by images.py). Verified the label read by yaarian.sh in both.

- main7-a — bcc3633a8c4858bb0d69de24da83bdb90e32e82b
- main7-b — bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb

Same compiled code in both. Only the revision label distinguishes versions for this exercise.

## 5. Unchanged try-outs

| Command | Exit | Lines beginning with ok |
|---|---:|---:|
| `npm run try:server-set -- yaarian-backend:main7-a` | 0 | 27 |
| `npx --no-install tsx scripts/try-server-logs.ts yaarian-backend:main7-a` | 0 | 41 |
| `npx --no-install tsx scripts/try-front-door.ts yaarian-backend:main7-a` | 0 | 29 |

All three ended with `all checks ok`. The 97 lines include the explicit push-token omission (the server has none). The planted log marker was found once per container. The door returned an empty 502 in 2 ms while the server was stopped, then 200 after it started. These scripts chose their own project names and ephemeral ports.

## 6. Combined run

`python3 ../../data/main7/together.py` exited 0. Used yaarian-main7-astra and yaarian-main7-astra-door on 127.0.0.1 ports 27930–27936. The scratch version command uses the test project, local lock directory, server compose plus docker-compose.try.yml, and restricts image listing to the two test tags. The look copy relocates its lock. Both the database and certificate storage used tmpfs. The phone was an HTTPS client verifying the internal certificate for main7.test. Alarm callbacks went to a local HTTP listener.

In order, `server up -d --wait --pull never postgres redis`, `deploy main7-a`, `door up -d --pull never`, then a single committed row in a probe table. The next rows show the checks after each change. All commands exited 0 except the deliberate diagnostic while stopped. The program contains the full compose arguments.

| Stage | Running and chosen | Backend container | HTTPS healthz / v1/catalog | Probe | look exit / callbacks |
|---|---|---|---|---|---|
| Initial | main7-a | 0151ececca0e | 200 / 200 | 1 row | 0 / 3 |
| deploy main7-b | main7-b | 3c39ba848053 | 200 / 200 | 1 row | 0 / 3 |
| back main7-a | main7-a | 188f9afd36d6 | 200 / 200 | 1 row | 0 / 3 |
| door stop | server still up | — | no connection | unchecked | 0 / 3 |
| server stop | stopped | — | door closed | unchecked | 1 / 0 |
| server up -d --wait --pull never then door up -d --pull never | main7-a | 188f9afd36d6 | 200 / 200 | table gone | 0 / 3 |

All four `status` calls exited 0 with healthy and ready, zero restarts, Postgres and Redis healthy and both versions listed as deployable. Running image IDs matched the chosen tags. The five healthy looks each gave 13 ok lines and one callback per category (15 total). Closing the door alone left the server alarm green. A manual look after stopping the server correctly reported readiness, all three services, urgent and erasing unavailable, with no callbacks. No timer was installed. The row survived both version changes. Stopping Postgres cleared its in-memory data, so this run cannot establish persistence across a full stop with disk storage.

The client sampled GET /healthz through the same running door during both changes, waiting 150 ms between requests. Deploy gave 46 HTTP 200 and 8 HTTP 502, about 1.22 s from first miss to sustained success. Back gave 46 HTTP 200 and 7 HTTP 502, about 1.07 s by the same measure. All 107 samples got HTTP replies. Both sequences began and ended at 200. The door reached both replacement containers without intervention. Alarms were checked at the stages shown, with no sampling during the brief outages.

## 7. Disposition and limits

No unexpected product failure remained to isolate or attribute to a merge. The superseded lint invocation, sandbox access errors and expected stopped-set diagnostic are accounted for above. No local full backend or mobile suites, public certificates, physical phones, named volumes, external callbacks, real deployment or machine restart. No repairs or pushes.

Cleanup — `door down`, `server down` and removal of the private live and started tags exited 0 inside together.py. `python3 ../../data/main7/finish.py` exited 0, verified 0 containers and 0 networks for all six project names, checked both revision labels, removed the two main7 images by full name and verified no main7 tags left. Scratch retained as requested. Final `git status` exited 0, clean.
