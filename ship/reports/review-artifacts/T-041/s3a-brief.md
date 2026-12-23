# T-041 S3a: one live call per person (backend, CRITICAL)

Decision: D-292. Design note: `ship/reports/review-artifacts/T-041/t041-s3-calls.md` (main checkout). Where this brief and `tasks/T-041.md` differ, D-292 and this brief win.
Branch `agent/T-041-s3a-one-live-call`, stacked on #197 (`agent/T-041-s2-schema`, head `4e98401dbc71c506280616563ecc4e107a04305c`). If #197 changes, the orchestrator tells you.
Read first: `git show 20615d72:docs/project-map.md` (backend and calls), the design note (all of it), `docs/review-protocol.md` section 2.

Read-back first: answer the five lines (goal; larger feature; what must not be touched; what depends on it; what you do not know) and STOP until you get an answer.

## What it does, for a person
Somebody who is in a call, or is being rung, cannot start another call and cannot be rung by a third person. The third person only sees "This friend can't take calls right now", the same answer as when that friend has switched calls off. Nobody learns that the friend is in a call, or with whom.

## Build
1. **Migration `027_one_live_call.sql`**: exactly section 2 of the design note: lock the table, end the extra live calls (accepted before ringing, then the newest), queue their `room_cleanup`, then the exclusion constraint `calls_one_live_per_person`.
   My test of the constraint on the project's Postgres is `one-live-call-probe.test.ts` beside this brief (6 of 6 pass). Use it as the start of test 1.
2. **Also in 027 (F-T-041-382)**: a CHECK that the `id`, `room_sid` and `room_nonce` of a call that is NOT a friend call have exactly the shape the server makes today. Find the code that makes each of the three and quote it (file:line) in the PR text. `room_sid` and `room_nonce` may be NULL where the code leaves them NULL. Friend rows are not checked. The CHECK must refuse line breaks and free text.
3. **`src/calls/routes.ts`**
   - `decideRing`: two facts in its one statement, `mineBusy` and `theirsBusy` (a live call of that person other than the pair's own friend call). Order: today's refusals first, then `mineBusy` 409 `conflict`, then `theirsBusy` 409 `receiving_off`. Both busy: the caller hears only about itself.
   - When the INSERT returns no row: read again whether the CALLER has a live call: yes `conflict`, no `receiving_off`. Two friends who ring each other at once still get 201 and `conflict`.
   - Keep `ON CONFLICT DO NOTHING`. The INSERT stays the last statement that can wait.
   - `kind = 'friend'` in `readProbeTarget` and in the look-up of the previous call, so a practice call of the same two people is never probed, ended or replaced.
4. **Lock scan rule S0-12** (design note, section 3): (a) `INSERT INTO calls` only in `POST /v1/calls`, always with `ON CONFLICT DO NOTHING`; (b) `UPDATE calls SET state` only in `calls/`, with a WHERE that names a state. One mutant for each. If an existing UPDATE does not name a state yet, that statement belongs to S3b: say so and write (b) so that it lists exactly those statements as known, each with its reason.
5. **F-T-041-381**: the catalog test in `talk-schema.test.ts` also compares `data_type`, and it fails on an unexpected index on `calls`.

## Tests, red first
Section 6 of the design note, S3a 1 to 6. The first commit holds the failing tests. No sleeps: use `PairLockScenario` (`hold`, `park`, `waitBlocked`). In test 5 the busy answer and the `receiveCalls: false` answer are compared as a whole: status, body and headers, also in the race.
`backend.test.ts:758` and every existing test stay as they are. If an existing test has a person with two live calls, STOP and tell me.

## Do not touch
`packages/shared/**`, `026_talk_requests.sql`, `rooms/`, `safety/`, `consent/`, `apps/mobile/**`, any package. No route for practice calls (S6), no row union or `TalkCallView` (S3b). Do not reformat the statements the existing lock scan tests replace (`lockCall`, the start of `readCall`, the first statements of `POST /v1/calls`).

## Size
About 370 changed lines. If it goes above 450, stop and tell me.

## Checks and finish
- `npm ci --ignore-scripts` from the lockfile is fine. Typecheck and lint may run beside ONE vitest process. Then the new files, `talk-schema`, `backend.test.ts`, `lock-sites.*`, `pr159-*`, `pr162-*`, `sweep*`, `cleanup-*`, `calls-warmup-consumer`, `consent-s5b-*`. Then `bash scripts/check.sh`, on its own.
- Use a test database of your own as the existing tests do; never change the compose stack.
- Mutants in a scratch copy: the constraint without `accepted`; without `ringing`; without the callee; `theirsBusy` answered with `conflict`; no second read after the INSERT; `kind = 'friend'` removed in each look-up; no `room_cleanup` for the loser. List the test that fails for each.
- PR against `agent/T-041-s2-schema`, not draft, titled `feat(yaarian): T-041 S3a one live call per person (D-292) (CRITICAL)`. The text says what a person notices, the known limits from D-292 and what was not verified.
- Push WIP at least every 30 minutes. Finish with a message to me: head, results, open points.
- Never delete files (own scratch only with `agent-scratch-clean`). A command blocked by dcg is reported with its code; a blocked git command is not replaced by anything else. No `git fetch`. Nobody pushes to `main`.
