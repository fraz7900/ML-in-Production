# T-041 S2: database tables for practice calls (one migration)

Branch `agent/T-041-s2-schema`, from `main` (needs #187 and #188, both merged). One PR, about 400 changed lines, tests included.
Spec: `tasks/T-041.md`. Design: `practice-calls-design.md` in this folder, sections 2.1, 2.2, 2.4, 2.5. **Where this brief differs, the brief wins.**

## Files

- New: `services/backend/migrations/026_talk_requests.sql`, `services/backend/src/talk-schema.test.ts`.
- Nothing else in `src/` or `packages/`. No `live_slots` (S3), no route, no change to an existing trigger or test. If an existing test fails, stop and ask.

## The migration

1. First statement: `LOCK TABLE calls IN ACCESS EXCLUSIVE MODE;` before any CREATE (the design lists the tables first; that is wrong, see the
   comment in `022_call_refs.sql`).
2. `talk_requests` as in design 2.1, with these changes:
   - `language text NOT NULL`.
   - `status` stores the real cause, so no second column is needed: `pending`, `accepted`, `cancelled` (ONLY the asker's own act), `declined`,
     `expired`, `withdrawn_call` (one of the two entered another call), `withdrawn_block`, `withdrawn_staff` (suspension or restriction),
     `withdrawn_switch` (the kind was switched off). Clients see everything after `cancelled` as `closed` (F-T-041-27); S6 does that.
   - `CHECK (expires_at > created_at AND expires_at - created_at <= interval '5 minutes')`, the contract's `MAX_TALK_REQUEST_TTL_SECONDS`.
3. The guard, one BEFORE UPDATE trigger on `talk_requests`: refuses an update when the old status is not `pending`, when any column other than
   `status` and `closed_at` changes, or when the new status is `accepted` and `closed_at >= expires_at` (a request is expired AT `expires_at`,
   F-T-041-24; the design's `>` is wrong). Compare null-safe (`IS DISTINCT FROM`).
4. `call_kind_switches` (rows `practice` and `open`, both `false`) and `call_kind_restrictions`, as in design 2.1.
5. `calls`, as in design 2.2, with these changes:
   - No backfill of `ended_at` and `end_kind`. For calls that ended before this migration the time is unknown, so both stay NULL; an invented time
     would look like a fact. The CHECKs of the design allow that for `friend` only.
   - `CHECK (planned_end_at IS NULL OR (planned_end_at > created_at AND planned_end_at - created_at <= interval '60 minutes'))`
     (`MAX_PRACTICE_CALL_MINUTES`), and `planned_end_at` only on a call that is not `friend`.
   - Name every new constraint, so that a test can say which one refused.
6. `call_attendance` as in design 2.4.

No text in any table may hold a handle, a message or free text: only ids, fixed words and times.

## Tests first (red, then green), in `talk-schema.test.ts`

Use the pattern of `call-refs-migration.test.ts` (own schema, migrate up to 025, seed, then run the loader).

1. Upgrade with rows in every call state: friend calls keep all their values, get kind `friend`, NULL in the new columns; running it twice changes nothing.
2. Friend calls work as before for a server that knows nothing about `kind` (its INSERT and its UPDATE to every state).
3. Each wrong state is refused by the named constraint: a practice call that rings, has a friendship, has no request, no `accepted_at` or no planned
   end; a friend call without a friendship or ring time, or with a request; a practice call `ended` without time and cause; a second call for one request.
4. The binding (F-T-041-21): a practice call is refused when the request is pending, closed, of another kind, or has other people or swapped roles.
   Also show that accepting the request and inserting its call works in ONE transaction, with an accepting-session digest set.
5. The guard: every immutable column on its own; every status after `pending` is final; accept one microsecond before, at, and after `expires_at`.
6. One pending request per pair in either direction; the same key twice for one asker is refused, and for two askers is allowed.
7. The two existing triggers on `calls` (session digest, `call_refs`) also work for a practice call.
8. No deadlock: the migration against a transaction that already holds a live call row and then inserts a call, and against one that updates an
   account and then reads a call. Park transactions with the existing helpers and `pg_locks`; no sleeps. If the second one can deadlock, do not
   hide it: say so in the report, with what the loader does on the next start.

Then run, unchanged: `call-refs-migration`, `call-refs-reports`, `report-evidence-migration`, `migration-loader`, `notice-schema`, `accept-marker`,
`consent-off-locks`, `calls-keyed-create`, `lock-sites`, and typecheck and lint. Independent files may run at the same time, at most three at once. No full
suite and no `scripts/check.sh` locally (the backup is still running); CI runs them.

## Limits

Postgres and Redis are already running: do not restart, stop or flush them. No new package. No delete, no `dcg allow-once`, no way around a dcg
block. Nobody pushes to `main`, force-pushes or deletes it. Push the branch, open the PR, do not merge it. Scratch goes under `data/` in the worktree.

## Report

Copy an existing `ship/reports/T-041.json` to `ship/reports/T-041.slice-S1.json` first, if there is one. Then
`shipctl report T-041 --status done|blocked ...` with the slice and the head SHA. Last message: head, files with line counts, red and green output, the exact
constraint names, what is not verified.
