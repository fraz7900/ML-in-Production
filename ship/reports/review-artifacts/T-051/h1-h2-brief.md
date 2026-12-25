# T-051 H1 and H2: a backend that can be shipped, and a check that it is really ready

Yaarian's backend runs today only through `tsx`, a development tool, on a developer's computer. To run it anywhere else it needs a real build and an image, and an answer to "is it ready?" that is not always yes. Both are needed whatever place is chosen later. Nothing is deployed, no account is opened, no image is published.

**Read:** `services/backend/{package.json,tsconfig*.json,README.md}`, `src/{index,app,config,db}.ts` (start, the 10 s of Fastify, migrations at the start, closing on SIGTERM), `infra/`, `scripts/e2e-backend.ts` (how a backend is started today), `DEPENDENCIES.md`, `PROJECT.md` ("Dependencies": no new package without its rules; the image's base is pinned by digest).

**Your folder** stays (`t-039-194-review-opus`). **Base: `origin/main`** (`fdbfc5f8`), because this goes to main on its own, before the practice calls. `npm ci` only if the lockfile differs from what is installed there; no new package.

## H1, the build and the image (branch `agent/T-051-h1-build` from `fdbfc5f8`, about 250 lines)
1. `npm run build -w @yaarian/backend`: plain JavaScript with the shared package, by the TypeScript that is already there; started with `node`, without `tsx`. The migrations and everything else that is read from disk at run time are found from the built place too (a test that starts the built server in an empty folder).
2. A `Dockerfile` for the backend: Node 24 (the version of `.nvmrc`), base image pinned by digest, several stages, only runtime packages, not root, read-only file system possible, no development file, no secret, no `.git`; `.dockerignore` for it. SIGTERM closes in order (PID 1).
3. The image is built and started locally against the running local Postgres and Redis with **its own new database** and its own settings of the kind `development`; friends and chat work through it (a short script or the existing `e2e-smoke` pointed at it); then the container that you started is stopped and removed by `--rm`. **No other container is started, stopped or changed; no `docker` command that deletes anything else** (images and volumes stay; name your image tag in the text).
4. A size and content check: list what is in the image; fail if a `.env`, a test file or `tsx` is in it.

## H2, `/readyz` (branch `agent/T-051-h2-ready` on top, about 150 lines)
1. `GET /readyz` answers 200 only when Postgres and Redis both answer within a short limit of its own (say which and why), and the migrations are done; otherwise 503 with a fixed word, nothing else. `/healthz` stays as it is (the process lives).
2. It takes no connection away from people when the database is slow: at most one look at a time, a result may be one second old.
3. No log line for a good look; one with a fixed word when it changes to bad, one when it is good again.
4. README: what the two answers mean, and that `/readyz` is for the machine itself and is never passed on by the front door.

**Both:** tests with one deliberate fault for each promise. No change in `auth/**`, `calls/**`, `rooms/**`, `consent/**`, `safety/**`, `talk/**`, `packages/shared/**`. If the build needs a change there (for example an import), stop and show me.
Checks: typecheck, lint, the touched tests, `check.sh`, `test:e2e` once; the full backend suite once at the end of H2, when no other runs (`pgrep -af "maxWorkers=3"`). Commands: no heredoc, no `sed`, no variable in a redirect, short single steps; if dcg blocks a command: stop that step, report code and command, no other way. The guard may ask me for `docker` commands: say what each does.
Texts `data/pr-t051-h1-body.md`, `-h2-body.md` (what this brings for users: nothing yet; what changes; tests; results; limits; last line `🤖 Generated with [Claude Code](https://claude.com/claude-code)`). The repository is public: no personal, cost or tester details. No pull request yet.
Finish with: heads, lines, image size, each point with its test, what you are not sure of.
