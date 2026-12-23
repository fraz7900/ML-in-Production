# T-041 S3b: `calls/` learns the kind of a call (backend, CRITICAL)

Decisions: D-292, D-299. Design notes in this folder: `t041-s3-calls.md` (sections 1, 5, 6 "S3b") and `t041-s4-rooms.md` (section 9: what S4 needs from S3b). Where `tasks/T-041.md` or `practice-calls-design.md` differ, D-292 and this brief win.
Branch `agent/T-041-s3b-call-kind`, stacked on #205 (`agent/T-041-s3a-one-live-call`). The orchestrator gives you the head.
Read first: `git show 20615d72:docs/project-map.md` (backend and calls), both notes, `docs/review-protocol.md` section 2.

Read-back first: answer the five lines (goal; larger feature; what must not be touched; what depends on it; what you do not know) and STOP until you get an answer.

## What it does, for a person
Nothing yet: no practice call can exist before S6. Afterwards the server can show, end and time out a practice call like a friend call, and one practice call can no longer stop the server's clean-up work for everybody.

## Build
1. **`CallRow` as a union on `kind`** (`routes.ts:23-36`): friend row (`friendship_id` and `ring_expires_at` set) or practice row (both `null`, `planned_end_at` and `talk_request_id` set, state only `accepted` or `ended`). `lockCall` reads the friendship for `friend` only and keeps its declared signature, also `live: true`, so that `rooms/` compiles without an edit.
2. **Replies** (`callView`, `callReply`, `withMarker` in `accept-session.ts`): a practice call replies with `TalkCallView`; `language` is one plain read from `talk_requests` by id. The accept marker keeps its rule (D-112). A stranger still gets 404. `open` and an unknown kind have no view: 404.
3. **Times**: `readCall` and `reconcileAcceptedCalls` use `planned_end_at` for practice (`CASE` on kind). `callDeadline` never throws: practice = `planned_end_at`; `open`, an unknown kind or a missing time = `0` (due now). `expireCall` then ends such a call.
4. **Ending**: `finishCall` gets an optional last argument for the cause: `hangup`, `time_up` (from `expireCall`), else `lost`, and is exported with `lost` as a possible value. For a kind that is not `friend` it also sets `ended_at` (database clock, never before `created_at` or `accepted_at`) and `end_kind`. Friend rows keep both NULL. The argument has a default: a block may never fail because a cause is missing.
5. **Old state in every UPDATE**: the three statements on S0-12's S3b list name the state they leave (`= $n` for the state just locked, `= 'ringing'` where it is a ring). No row updated in `finishCall` or `expireCall` is an error, never a silent pass. **Then the S3b list in `lock-sites.ts` is empty and is removed**, with its test changed to match; say so in the PR text, because that is the one existing test you may change.
6. **Actions**: a call that is not `friend` accepts only `end`; `accept`, `decline` and `cancel` are 409 `conflict`. One guard at the top of `deliverRing`: not `friend`, return.

## Tests, red first (`src/calls-kind.test.ts`)
Section 6 of the S3 note, "S3b" 1 to 3, and also:
- **One shared fixture** for an accepted practice call with its request, usable from `rooms/` tests later (S4 needs it).
- `prepareRoom` and `settleRoomProvisioning` with a practice row: the test creates a real room row with SID and nonce in the forms 027 checks.
- A practice call ended by hang-up, by its planned end, by a block and by the replacement of another call: cause, time, both people free for a third call.
- One maintenance pass with an overdue practice call and one with an unknown kind (a stubbed row, the table refuses it): the later steps of the pass still run.
- A repeated `end` returns the same call. Friend calls: replies and rows are the same as before, byte by byte, for ring, accept, end and expiry.
The first commit holds the failing tests. No sleeps.

## Do not touch
`packages/shared/**`, migrations, `rooms/`, `safety/`, `consent/`, `apps/mobile/**`, any package. No token or join by kind (S4b), no attendance (S4c), no route for requests (S6). If `rooms/` does not compile without an edit, STOP and tell me.

## Size
About 350 changed lines. Above 450: STOP and tell me BEFORE you open the PR.

## Checks and finish
- Typecheck and lint may run beside ONE vitest process: the new file, `one-live-call`, `lock-sites.*`, `talk-schema`, `backend.test.ts`, `accept-marker`, `pr159-*`, `pr162-*`, `sweep*`, `cleanup-*`, `calls-warmup-consumer`, `consent-s5b-*`, `rooms-s4*`, `join-*`, `room-generation`, `stale-room`. Then `bash scripts/check.sh`, on its own.
- Mutants in a scratch copy, a few side by side: `CASE` removed in each place; `callDeadline` throws; `ended_at` or `end_kind` missing; wrong cause; the action guard removed; the `deliverRing` guard removed; the state missing in each UPDATE; the "no row" error removed. List the test that fails for each.
- PR against `agent/T-041-s3a-one-live-call`, titled `feat(yaarian): T-041 S3b calls know their kind (D-292) (CRITICAL)`. Write the PR text to a file and send it with `gh pr create --body-file`; a text on the command line is blocked by dcg.
- Push WIP at least every 30 minutes. Finish with a message to me: head, results, open points.
- Never delete files (own scratch only with `agent-scratch-clean`). A command blocked by dcg is reported with its code. **A blocked git command (checkout, restore, reset) is reported and you WAIT; it is not replaced by editing the file back.** No `git fetch`. Nobody pushes to `main`.
