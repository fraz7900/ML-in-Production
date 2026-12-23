# T-048 S7: the server survives a lost database connection

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

Small server slice, about 100 lines with tests. Branch `agent/T-048-s7-lost-connection` (from `origin/main`, `8b8ba26e`), checked out in your folder, packages installed. Paths are under `projects/yaarian/services/backend/src`.

## What it is for
A reviewer saw this in a probe (F-T-048-167, `data/reviews/t048-s3b-opus-r1.json` in the main checkout `/home/fraz79/projects/paseo-trial-repo`, script `ship/reports/review-artifacts/T-048/s3b-opus-r1/lost-connection.mjs`): when PostgreSQL ends a connection **while it is in use** (a restart, a fail-over), the client raises an `error` event that nobody handles, and `index.ts` ends the whole server. `app.ts` listens for errors on the pools, which covers idle connections only. **After this slice only the request that used the connection fails; the server goes on.**

## Build (tests first)
1. **First show it with the real start file** (`index.ts`, in a process of its own, with a schema of its own): a request is waiting in a statement, its connection is ended with `pg_terminate_backend`, and the server exits. If it does not exit, stop and tell me: then the finding is wrong.
2. The repair in one place, for all pools: a listener for each connection (`pool.on("connect", …)`), one fixed log code without details, as `app.ts` does for the pools. No second line for the same loss if you can avoid it simply.
3. What must hold afterwards: the request that lost its connection gets a 500 or 503 as for any database error; the broken connection does not go back into the pool; the next request works; an uninvolved request that runs at the same moment is answered normally; the locks and the listener for revoked sign-ins (`auth/revocations.ts`, which has its own handler) behave as before.
4. Look for connections outside the pools (`new Client`), and say for each whether it is covered.
5. README, one short paragraph: what happens when the database restarts, and that the server does not have to be restarted.

## Rules
- Real errors must still end the process: `uncaughtException` in `index.ts` stays as it is. Do not catch more than the loss of a connection.
- No existing test changes; if one turns red, stop and tell me.
- Checks: single test files while you work, at most 2 workers; typecheck, lint, `bash scripts/check.sh`; the full backend suite once, **after asking me** (`--maxWorkers=4 --testTimeout=15000 --hookTimeout=15000`). The test Postgres is shared: end only connections of your own schema, chosen by `application_name`, never others.
- Commands as in D-331: new files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. A blocked plain command ends that step and is reported as not verified; a blocked git command: report the code and WAIT. Nobody uses `dcg allow-once`.
- No `git fetch`, no install, no `sudo`, no write outside your folder and `/tmp`, no private data to outside services. No `.ai-handoff.md`, mem0, memory files or ledger.
- WIP commits stay local; push once, when all is green. No pull request (GitHub checks are stopped). Nobody pushes to `main`, force-pushes or deletes a branch. Text into `data/pr-t048-s7-body.md`, without results of reviews.

Finish with a short message: head, lines, what each test proves, results, open points.
