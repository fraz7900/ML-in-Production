# T-048 S1+S2: a sign-in lasts a year, and the number of the installed app is stored only as a hash

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Branch `agent/T-048-s1-year-and-hash`, checked out in the current folder, from `origin/main` (`8b8ba26e`); packages installed, shared code built. CRITICAL area (`auth/**`) and a migration.
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`): the design `ship/reports/review-artifacts/T-048/design.md`, sections **1, 2, 3.1 (to understand), 3.3, 9 (S1+S2), 10**; the reviewer's tried SQL in `design-opus-r1/` beside it; D-341, D-349, D-350, D-353 in `ship/decisions.md`; `docs/project-map.md`; how migrations are loaded and tested (`services/backend/src/db.ts`, `migrations/`, `consent-migration.test.ts`).

## What it is for
An account can only be reached from the phone it was made on. (1) A sign-in lasts one year after its last use instead of 30 days. (2) Later a phone will be able to close its old account and make a new one; then the number of the installed app ("install id") is as powerful as a password. So the server keeps only its hash, from now on and for the old rows.
**After this slice nothing else changes for anybody:** a second registration from the same phone is still refused with the ordinary 409.

## Build
1. One constant of 365 days for registration and renewal (`auth/routes.ts`). No `GREATEST`.
2. Migration `029_account_lines.sql` exactly as section 3.3: `install_hash` with backfill, `install_id` to NULL, the insert trigger, the partial unique index, `line_id` with its two indexes, `closed_at`, the status `closed` with its check, `sessions_by_account`. 026 to 028 belong to other branches; the loader allows the gap.
3. The registration looks up and writes by hash; `Account["status"]` in `db.ts` gets `closed`. No other code uses `line_id`, `closed_at` or `closed` yet: only what is needed so that types and checks are right.
4. README: the year; the hash; before S3 is switched on, the human deletes dumps and backups that still hold plain ids.

## Tests first (section 9, S1+S2)
The list there, and: an old server on the new tables (main's own INSERT) with a known, a banned and a new phone; both letter cases; the new server on rows of the old one; no column, log line, reply or error text holds an install id or its hash; the locks of the migration (which tables, in which order). *May change:* `session-routes.test.ts:127-128` and `consent-migration.test.ts:46-62`, for the reasons in the design; nothing else without asking me.

## Limits
- About 300 lines with tests. Not in this slice: closing an account, copying blocks, the app, `packages/shared/**`, packages.
- Checks: typecheck, lint, the auth, migration, scan and `backend.test.ts` files, then the full backend suite ONCE with `--maxWorkers=4 --testTimeout=15000 --hookTimeout=15000` (**ask me before you start it**); `bash scripts/check.sh`. Other agents use the test database; repeat a time-out by itself.
- WIP commits stay local; push once, when all is green; no pull request (D-308); its text into `data/pr-t048-s1-body.md`.
- So that the guard dcg can judge your commands (D-331): new scratch files with the Write tool, full paths, short plain commands; no heredoc, no variable in a redirect, no `rm` or `mv`. A blocked command: that step ends and you tell me the code; a blocked git command: you WAIT. No `git fetch`, no install, no `sudo`, no `shipctl report`. Leave the data of earlier agents alone. Nobody pushes to `main`.

Finish with a short message: head, lines, what each test proves, results, open points.
