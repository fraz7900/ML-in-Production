# T-053 S1b: until when and why (server), with the open points of S1a

S1a keeps the sign-in of a suspended person. Now the server can also say until when the suspension lasts and why, in broad words. Nobody suspends anybody yet (D-491); nothing in this slice lets anybody do it.

**Read:** the contract that the orchestrator has just written: `packages/shared/src/account-status.ts` (its comments are the rules); your own S1a; `data/reviews/t053-s1a-opus-r1.json` in the main checkout with `ship/reports/review-artifacts/T-053/s1a-opus-r1/barred.probe.test.ts`; migrations 001, 029, 032; how `GET /v1/me/practice` is built (`talk/reads.ts`).

**Your folder** stays; it is on `agent/T-053-s0-contract` (S1a and the contract). **Branch:** new `agent/T-053-s1b-account-status` from it. `npm run build:shared` first.

1. **First commit, the open points of S1a:** 77 (the reviewer's probe P1 as a lasting test: over ALL signed-in routes, found from the server itself, only renewal, sign-out and the new status route let a barred person in), 78 (the scan finds the other spellings of a 401, also `reply.code(401)`), 76 (the second look has a small time of its own on the v3 routes and after a long wait; if that costs more than about 15 lines, say so and leave it).
2. **Migration 035** (the next free number; T-050 takes the one after): `accounts.suspended_until timestamptz` and `accounts.status_reason text`, with a check of the five words; what is allowed together with which `status` (a constraint: neither with `active` or `closed`; no end with `banned`; both may be empty for a row from before). No long lock on `accounts`; an older server beside the new schema works.
3. **`GET /v1/account/status`:** the three shapes of the contract; for a barred person allowed, `no-store`, the usual limits. A row from before without a reason answers `rules`. A closed account: 401.
4. README: the two columns, what "until" means (ended by the server's loop, which comes with S3; until then by nobody), one line for a rollback.
5. Tests, red first, one deliberate fault for each promise.

About 200 lines, past 280 tell me BEFORE the last tests. CRITICAL (`auth/**`). No further change in `packages/shared`. Checks: the touched files, `auth/**`, migrations, lock scans, typecheck, lint, `check.sh`, `test:e2e` once; the full backend suite once at the end when no other runs. Commands as before (no heredoc, no `sed`, no variable in a redirect). Text `data/pr-t053-s1b-body.md`. The repository is public. An account limit may be near: commit and push every step.
