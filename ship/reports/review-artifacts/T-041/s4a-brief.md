# T-041 S4a: a place for "this person's email is confirmed" (backend, migration only)

Design: `t041-s4-rooms.md` in this folder, section 2 "Email (a)", section 8 "S4a", section 9. Decisions: D-252 (both people need a confirmed email before a practice call), D-299, D-320.
Branch `agent/T-041-s4a-email-time`, stacked on #205 (`agent/T-041-s3a-one-live-call`, head `ee4a9900`, in the local refs), because the number 027 is taken there.

Read-back first: answer the five lines (goal; larger feature; what must not be touched; what depends on it; what you do not know) and STOP until you get an answer.

## Build
1. `migrations/028_email_confirmed_at.sql`: `ALTER TABLE accounts ADD COLUMN email_confirmed_at timestamptz;` Nullable, no default, no backfill. A comment in the file: a time, never an address; never sent to anybody and never logged; no server code writes it before the email task; while it is NULL for either person, every practice call is refused.
2. Nothing else in production code. No route, no contract, no reader. If a type or a `SELECT *` hands the new column to a client, a log line or a push without any change of yours, STOP and tell me: that would be a leak and changes the plan.

## Tests, red first
1. Upgrade: accounts from before 028 and an account registered afterwards through the API have NULL; there is no default. Pattern: the upgrade tests in `one-live-call.test.ts` and `talk-schema.test.ts`.
2. Privacy: with the column set in SQL, no reply of any route that shows an account, a friend, a request, a chat or a call contains the time or the name of the column, and neither does any log line, event or push. Pattern: `account-created-at-privacy.test.ts`; reuse it, do not copy it.
3. The writer scan: no file under `src/` (tests excepted) names `email_confirmed_at`, except a list that is empty today. It must find a planted writer, also in a template string and with a line break in the statement.
4. If a catalog test lists the columns of `accounts`, extend it; do not loosen it.

## Limits
About 100 changed lines; above 180 STOP. Only the migration, tests, and a comment. No `packages/shared`, no package.
**The test database is busy:** another agent runs the whole backend suite. Run only your own files and the ones you changed, with at most 2 workers, until I say otherwise. Typecheck and lint as you like. `bash scripts/check.sh` at the end.
Broken copies: a default of `now()`; NOT NULL; a planted writer; the column added to one reply. List the failing test for each.
**Push once; open NO pull request yet** (GitHub starts no checks, D-308). Text of the later pull request: `data/pr-s4a-body.md`. Finish with a message: head, results, open points.
You are in a reused review folder: leave the files in `data/` that are not yours. Never delete files (own scratch only with `agent-scratch-clean`). A command blocked by dcg is reported with its code; a blocked git command is reported and you WAIT. No `git fetch`. Nobody pushes to `main`.
