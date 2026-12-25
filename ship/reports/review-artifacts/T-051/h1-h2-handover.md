# T-051 H1 and H2: taking over (the builder stopped at an account limit)

Read `h1-h2-brief.md` in this folder first; it holds, with these answers of the orchestrator to the builder's questions: the server stays on `127.0.0.1`, the image is run with `--network host`, no `HOST` setting (the webhook listener too: name both as limits). **Nothing is pulled, built or started with Docker until the user has answered question 19**; the `Dockerfile`, `.dockerignore` and the content check are written and committed unbuilt; tag, exact version, digest, age and size of the base image (`node:24.x.y-trixie-slim`) are looked up on the registry's public page and stand in the text. The content check fails on a `.env` or `tsx` anywhere under `/app` and on our own test files; test files of other packages are counted, not failed. A database that a run creates is dropped by that run, by its full name, and no other. `/readyz` has its own pool of one connection and a 1 s limit for Postgres and Redis each; the start order stays; "migrations done" is a flag.

**State** in `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-opus`:
- `agent/T-051-h1-build` `07f05a1e` and `agent/T-051-h2-ready` `72ddfe92`, both pushed, from main `fdbfc5f8`.
- Uncommitted on the H2 branch: `package.json`, `scripts/e2e-built.ts`, `.dockerignore`, `scripts/check-image.ts`, `services/backend/Dockerfile`. They are the last part of H1 (Docker files unbuilt, content check).
- **The full backend suite at `72ddfe92` ended with exit code 1; nobody has looked at the reason yet.**
- `.s3f-lint.log`, `.s3f-tc.log`, `projects/yaarian/apps/mobile/.s3f-keep` belong to somebody else: never commit them.

**What is left**
1. Look at `git diff` and the untracked files; understand them before you change anything.
2. The full backend suite once more (when no other runs: `pgrep -af "maxWorkers=3"`): `npm test -w @yaarian/backend -- --maxWorkers=3 --testTimeout=15000 --hookTimeout=15000` from `projects/yaarian`. A red test: run its file alone; find out whether it is H2, an unsteady test that main already has, or the computer. Repair what is ours, name the rest with the first error line.
3. Commit the Docker files and the content check as `agent/T-051-h1b-image` on top of `72ddfe92`; the check's rules are tested without an image.
4. `check.sh`, typecheck, lint, `test:e2e` once.
5. The three texts `data/pr-t051-h1-body.md`, `-h2-body.md`, `-h1b-body.md` (drafts may lie in `data/`).
Finish with: heads, lines, each point of the brief with its test, the reason for the red suite, what you are not sure of.
