# T-025 Phase 1 · Ending calls at once on ineligibility (F-T-019-103)

Design only (D-049 item 3, 2026-12-19). Fix pass 1 (`tasks/T-025.fix1.md`; round-1 index in §10). Written against
`origin/main` (line numbers as of e30faaf). Governing rules: PROJECT.md product rules (consent is private, revoking
is silent; block; suspension and ban), D-004 (media termination, accepted outage gap), D-001 (nothing is settled on a
timer). Companion to `join-check.md` (T-019): its §4.5 sweep stays the last backstop, never the primary path. Open
questions are in §8. Paths are relative to `services/backend/src/`; `shared/` means `packages/shared/src/`;
migrations are in `services/backend/migrations/`.

**Principle.** Every transition that makes a live (ringing or accepted) call ineligible ends that call **in the same
database transaction** as the transition, through one helper built on `finishCall`. Removal from LiveKit then runs
from that transaction's own post-commit cleanup (path `finish`), exactly as hang-up and block do today. No RPC runs
inside the transition's transaction. Direct SQL edits are not a supported transition; a separate scan (§1.2) ends
the calls they leave behind.

## 1. Paths

Today: `finishCall` (`calls/routes.ts:87-93`) sets `state = 'ended'`, queues room cleanup (`queueRoomCleanup`,
`rooms/media.ts:234-238`, which defers `cleanRoom` to post-commit via `deliver.required`) and delivers `call.ended` to
both participants (`calls/routes.ts:91`). It is called on hang-up (`calls/routes.ts:317`), deadline (`expireCall`,
`calls/routes.ts:96-97`), live-call repair (`calls/routes.ts:258-259`) and block (`safety/routes.ts:52-56`, for
ringing and accepted calls). `change()` enqueues events, then awaits every `deliver.required` action after commit
(`delivery.ts:212-226`), so the request that ends a call waits for its first cleanup attempt.

| Transition | Trigger today | Owner | Accepted call | Ringing call |
|---|---|---|---|---|
| Consent withdrawal | `PUT /v1/friendships/:id/call-consent` `enabled:false` deletes the row (`consent/routes.ts:91`); the call keeps running | T-025.2 | `finishCall(…, "hangup")` | withdrawer is caller: `cancelled`; callee: `declined` |
| Unfriend | no route | unfriend task (OQ-2); calls §1.1 in its transaction | `finishCall(…, "hangup")` | as consent withdrawal |
| Suspension, ban, reactivation | no route or script writes `accounts.status` (`001_core.sql:9`); only tests do, by SQL (`backend.test.ts:1951`) | T-025.3a `setAccountStatus`; T-025.3b operator entry point (§1.4) | `finishCall(…, "ended")` | `finishCall(…, "ended")`, as block |
| Direct SQL edit (status, consent row, `removed_at`, `blocks`, `declared_adult`) | none | T-025.1 scan (§1.2), backstop only | `finishCall(…, "ended")` | `finishCall(…, "ended")` |
| Block | `POST /v1/blocks` | unchanged (`safety/routes.ts:30-65`) | `finishCall(…, "ended")` | same |
| Receive-calls off, quiet hours | `PUT /v1/me/call-settings` (`consent/routes.ts:115-124`); quiet hours also start by clock | T-025.2 (ringing only) | **not ended** (§1.3) | callee's own ringing calls: `declined` |

Other moderation inputs (an age-assurance failure, account deletion, a `declared_adult` correction) are account
deactivations: they go through `setAccountStatus` or call §1.1 in their own transaction. Warm-up is never revoked.

### 1.1 The helper (`calls/`)

`endIneligibleCalls(db, deliver, services, scope, initiator)`: `scope` is a pair `{a, b}` or one account;
`initiator` is the participant whose own action caused the transition, or `null` (moderation, scan). The caller
already holds the scope's account lock(s) (§3). **It never throws for call state**: every state edge case ends in a
terminal state and the caller's normal response. It:

1. `SELECT * FROM calls WHERE state IN ('ringing','accepted') AND <scope> FOR UPDATE` (at most one per pair,
   `active_call_pair`, `001_core.sql:78-79`; an account can have one per friend).
2. For each: `expireCall` with fresh `dbNow` (as block, `safety/routes.ts:53`); skip if no longer live.
3. Re-evaluate with `relationship` (`calls/routes.ts:52-65`) on the transaction's own state; `warmedUp` from
   `friendships.warmed_up_at`; with `scope = account` the peer's account row is read without a lock (a concurrent
   peer transition is serialized on the call lock and is idempotent). Still eligible → leave it. State-based, not
   change-based: a repeat ends nothing twice and still ends a call whose earlier transition was missed.
4. Accepted: `finishCall(db, deliver, services, call, initiator ? "hangup" : "ended")`.
   Ringing with an initiator: the action route's guarded update and events (`calls/routes.ts:318-333`): initiator is
   caller → `cancelled`, callee → `declined`, `queueRoomCleanup`, `call.<state>` to both. If the guarded update
   matches no row (the ring deadline passed between steps 2 and 4), call `expireCall` with fresh time and continue;
   never the route's `409 ring_expired` (`calls/routes.ts:326-329`, which commits via `db.ts:20`).
   Ringing without an initiator: `finishCall(…, "ended")` (block's behaviour).
5. Return the ended call ids. No RPC, no `occupied()` probe (unlike `POST /v1/calls`, `calls/routes.ts:258`).

Post-commit cleanup for these calls is wrapped: an error from `cleanRoom` (DB or RPC) is caught, logged as a fixed
code and leaves the row for `retryRoomCleanup`; it never changes the transition's response (§5).

### 1.2 Backstop scan (`calls/`, own loop)

`finishIneligibleCalls(services)` runs on **its own interval** (`INELIGIBLE_SCAN_INTERVAL_MS`, default 1000), not in
the serial maintenance chain (`app.ts:106-116`), whose passes are skipped while one runs (`app.ts:107`) and are held
up by RPC-bound steps (`retryRoomCleanup`, `prepareRoom` probes). Each tick: one indexed query for up to 25 live calls
where either account is not `active` or not `declared_adult`, the friendship is removed, a block exists either way,
or mutual consent is missing (the VoIP recheck's predicate, `calls/routes.ts:208-221`). Each call is ended in its own
transaction (`lockCall`, `calls/routes.ts:41-50`, then §1.1 with `scope = {caller, callee}`, `initiator = null`)
under `SET LOCAL lock_timeout` (`INELIGIBLE_SCAN_LOCK_TIMEOUT_MS`, default 1000). A lock timeout or error skips only
that call (fixed-code count) and it is retried next tick. The scan awaits each commit, **not** the cleanup: post-commit
`cleanRoom` runs detached, at most `INELIGIBLE_SCAN_CLEANUP_CONCURRENCY` (default 4, below the pool's 10) in flight,
tracked for shutdown like `maintenance` (`app.ts:120-122`); with no free slot the row stays due (default
`retry_at = clock_timestamp()`, `004_call_media.sql:12`) for `retryRoomCleanup`. The scan makes no RPC before commit
and never settles a provisioning or cleanup record (D-001).

**Bound** (holds during a LiveKit outage): a SQL-only transition's call is `ended` and its events are enqueued within
one scan interval + DB work + the lock wait in front of that call, which is at most the current holder's hold time
(§3: about 2–4 s behind a mint, `prepareRoom` or `POST /v1/calls`) and otherwise the next tick after a 1 s timeout.
Removal: path `finish` when a slot is free, else `cleanup`. **Scan down** (loop failing; logged per pass as
`ineligible_scan_failed`): the DB call stays `accepted` and no `call.ended` is sent, but token mint and the join check
still refuse on relationship state (`rooms/routes.ts:33-38`; `join-check.md` §2 step 4d), the T-019 sweep removes
connected participants within one inventory cycle (§4.5), and the duration deadline still ends the call.

### 1.3 Receive-calls and quiet hours

Ring-time settings: `callRingEligibility` checks them (`calls/routes.ts:67-75`, `shared/calls.ts:257-262`),
`roomTokenEligibility` does not (`shared/calls.ts:279-287`), and `join-check.md` §2 step 4 applies them at ring time
only. They **never end an accepted call**; the user hangs up. For a **ringing** call the server already refuses accept
(`calls/routes.ts:313-315`) and the VoIP push (`calls/routes.ts:227-230`). T-025.2 adds: after `PUT
/v1/me/call-settings` commits, each ringing call with `callee = me` gets its own transaction (`lockCall`, re-check
`ringEligibility`) and is `declined` if ineligible (the callee's own action). Quiet hours that begin by clock during a
ring need no path: accept is refused and the ring expires at `ringExpiresAt`. UX only; safety rests on accept and mint.

### 1.4 Operator entry point for suspension and ban (T-025.3b; F-T-025-1)

Event delivery and `deliver.required` cleanup are in-process (per-pool queue, `delivery.ts:182`, `214`, `230`), so a
separate CLI process could commit the end but could not deliver `call.ended` to the server's sockets. The entry point
is therefore an **internal admin route in the backend process**:
- `POST /internal/admin/account-status`, body (backend-local strict Zod, not in `@yaarian/shared`)
  `{ accountId, status: "active" | "suspended" | "banned" }`; 204 after `setAccountStatus` commits and its post-commit
  cleanup has run (or failed and been left for retry, §1.1); 404 unknown account; fixed error codes only.
- Served on a **dedicated listener** (`ADMIN_LISTEN_PORT`), like the T-019 webhook listener (`join-check.md` §1): not
  in public routing, session middleware or the client API. Unbound unless both port and `ADMIN_API_TOKEN` are set;
  127.0.0.1 in development and test; private ingress only in staging and production (config validation refuses a
  public bind).
- **Authentication:** exactly one `Authorization: Bearer <ADMIN_API_TOKEN>` header; the token is a config secret of at
  least 32 random bytes; compared as SHA-256 digests with `timingSafeEqual`; failure 401 with no effects. Body cap
  4 KiB. Logs carry only fixed codes and counts (no account id, header or body).
- README: operators suspend, ban or reactivate **only** through this route (a `curl` example on the private host),
  never by `UPDATE accounts SET status`; the scan is a backstop for mistakes, not a procedure. The moderation review
  workflow that will call it stays in the backlog (OQ-3).

## 2. Ordering and races

Order inside one transition: (1) account lock(s); (2) the transition write (consent delete, `removed_at`, status);
(3) §1.1: call row lock, state change, `room_cleanup` insert; (4) commit; (5) post-commit: `call.*` events enqueued,
then the first `cleanRoom` (`rooms/media.ts:208-232`: remove mapped identities, delete, confirm absence); (6) on
failure, backoff and alert (`rooms/media.ts:185-195`, `240-245`). Steps 2 and 3 commit together (A1c, A3c), so no
committed state has an ineligible relationship with a live call, except after a SQL edit until the scan (§1.2).

Races (section numbers are `join-check.md`'s):
- **Join check before the commit.** The join check probes before locking (§2 step 2), then takes `lockCall`; the
  transition waits on the account lock. If the join check allows, step 5 removes the participant (path `finish`).
- **Join check whose probe predates the commit** (B4b). It probed, then the withdrawal committed and its cleanup
  deleted R, then it locks: it sees `ended` and denies; its removal item completes on absence (§4.2 step 1). It must
  not start a stale repair or reserve a room from the outdated snapshot: §3 repairs only live accepted calls.
- **Join event after the commit.** Denied (call ended); cleanup due now on the same row (§4.3, `ON CONFLICT`).
  Duplicate removal items are harmless (§4.2).
- **Sweep pass (§4.5).** A synthetic join waits on `lockCall`, then denies. A listing after step 5 sees absence.
  The sweep never ends the call itself.
- **`room_started` or a late CreateRoom forward.** Not accepted → cleanup due now (§4.3). A pending
  `room_provisioning` row makes `finishCall` report `cleanupPending`; `cleanRoom` keeps it until proof (T-016, D-001).
- **Stale-room repair in progress (§3).** The row may carry a `stale_sid`. If the present room has that SID,
  `cleanRoom` closes it; if absent, the row is deleted (§3 steps 2–3, not accepted). If R has another SID, §3 step 2
  drops the row and re-evaluates R as a fresh `room_started`, which for a call that is no longer accepted makes
  cleanup due now (§4.3): one extra pass, no wait for the sweep. **Requirement on T-019.1e:** that re-evaluation runs
  immediately, not deferred to the sweep; if 1e defers it, the bound becomes one inventory cycle and §9 says so. B6b
  records the observed path. T-025 adds no `stale_sid` change.
- **Token mint racing.** The mint holds `lockCall`; the transition waits. A token minted just before the commit is
  covered by the join check and the `finish` removal (D-004: expiry is not relied on).
- **Two transitions at once** (withdraw + hang-up, withdraw + block, suspend + withdraw): serialized by account
  locks; the second finds the call not live and ends nothing (§3).

## 3. Idempotency and lock order

Global order, unchanged from T-016/T-019: **account rows (`lockAccounts`, ascending `id COLLATE "C"`, `db.ts:56-61`)
→ friendship, consent and block rows → call row → `room_cleanup` / `room_provisioning` rows**. Existing holders:
`lockCall` (accounts then call, `calls/routes.ts:46-47`); block (`safety/routes.ts:35-50`); consent PUT
(`lockActiveFriendship` → `lockAccounts`, `friends.ts:59-73`). New holders:
- Consent withdrawal and unfriend already hold both accounts (`lockActiveFriendship`); §1.1 adds the call lock.
- `setAccountStatus` locks **only the target account**, updates status, then §1.1 with `scope = account`, locking
  each live call without the peer's account lock. Deadlock-free: any other holder of that call lock holds the
  target's account lock first (excluded) or is `cleanRoom`, which never requests an account lock. No new call can
  appear: ringing and accepting need the target's lock (`calls/routes.ts:245`, `299`). Taking the peer's lock here
  would deadlock; A7b pins this.
- The scan takes `lockCall` per call (pair order); `cleanRoom` (call then cleanup lock, no accounts,
  `rooms/media.ts:197-200`) is unchanged.

**Lock budget** (`join-check.md` §2 step 3, §8). Transitions add no RPC under any lock, but they wait behind existing
holders that do: the token route (`lockCall` across a 2 s probe, `rooms/routes.ts:29`, `55`), `prepareRoom`
(`calls/routes.ts:158`, `164`), `POST /v1/calls` (both account locks across `occupied()`, `calls/routes.ts:245`,
`258`; up to two 2 s RPCs, `rooms/media.ts:88-96`) and `cleanRoom` during a live-call stale repair (several 2 s RPCs,
`rooms/media.ts:16`). New waits: a withdrawal holds both accounts while waiting ≤ one such hold for the call lock;
`setAccountStatus` holds the target's lock while waiting for each of its call locks in turn (the sum of the holds in
front of them). Meanwhile joins, mints, rings and accepts for the target and its friends queue behind those account
locks, and a join check may exhaust its 5 s budget and fail closed. That is safe (denial is correct for the target;
for a friend's unrelated call it costs availability only, the client retries) and is risk-listed (§9).

**Idempotency.** The end is decided from current state under the call lock (§1.1 step 3): one state change, one
`room_cleanup` row (`ON CONFLICT`), one end event per session for the transition that changed the state. A retried
request finds the call not live and returns its normal response (A6 pins the hang-up case).

## 4. What the other party's app sees

Goal: the end event tells the friend nothing that a normal hang-up, cancel, decline, block or duration end would not.
Revocation stays push-silent (PROJECT.md; `shared/signaling.ts:17-22`; `consent/routes.ts:94`). This is deniability,
not secrecy: non-mutual consent is already readable by design (OQ-1).

| Transition | Accepted: both sessions get | Ringing: both sessions get | Response to the initiator |
|---|---|---|---|
| Consent withdrawal by X | `call.ended`, `hangup` (as if X hung up) | X caller: `call.cancelled`; X callee: `call.declined` | the normal consent state (200), never 409 or 503 |
| Unfriend by X | same as consent withdrawal | same | the unfriend route's normal response |
| Suspension or ban of X | `call.ended`, `ended` (as block and duration end) | `call.ended`, `ended` (as block) | admin route 204 (§1.4) |
| SQL edit (scan) | `call.ended`, `ended` | `call.ended`, `ended` | n/a |

- No `consent.updated` reaches the friend; a withdrawal does not touch the friendship. A deactivated account's sockets
  are closed by the trigger (`005_session_revocation.sql:22-23`, `auth/revocations.ts:41`) and it drops out of the
  friend's list (`friends.ts:200`), as today; `ended` does not tell block, suspension, ban or deletion apart.
- Timing: events are enqueued after commit, before the first cleanup attempt (`delivery.ts:214-215`); they are
  best-effort hints (M1 delivery model). `GET /v1/calls/:id` shows the terminal state from the commit on.
- **Token reason order (T-025.4, depends only on `main`).** The token route answers by call state first: `expired` →
  `403 ring_expired`; any other non-accepted state → `403 not_accepted`; only an accepted call reaches the
  relationship reasons. Today `relationshipIneligibility` runs first (`shared/calls.ts:239-248`, `279-287`;
  `rooms/routes.ts:33-38`), so after a withdrawal the friend's reconnect gets `no_mutual_consent`, and after a block
  `not_friends`. The fix is in the route; no contract change.
- **Clients (T-015):** on any `call.ended`/`declined`/`cancelled` for the current call, stop the microphone and leave
  at once (D-004); when the user withdraws consent or unfriends during a call, end its own media first. Because events
  can be dropped, the in-call screen also re-reads `GET /v1/calls/:id` on every socket reconnect and periodically
  while connected (interval for T-015), and leaves on any terminal state. No reason is shown beyond "Call ended".
- **Contract:** no `@yaarian/shared` schema change (`CallEndReason` has `hangup` and `ended`, `shared/calls.ts:32-34`).
  Optional comment-only change (OQ-4): extend the `CallEndReason` comment and `signaling.ts` delivery rules.

## 5. LiveKit unreachable (D-004, D-001)

The transition calls no RPC before commit, so an outage cannot delay its commit or roll it back: the call is in its
terminal state and the `room_cleanup` row exists in the same commit. Post-commit `cleanRoom` fails; the row backs off
(cap 30 s), raises `room_cleanup_stuck` at the configured attempts or age (`rooms/media.ts:185-195`), survives
restarts and is retried until confirmed absence with no pending provisioning. Token mint is refused at once (state
check). A join is denied when the join check runs, but its removal (`join-check.md` §1 fail-closed) cannot complete
while admin RPCs fail. No timer, token expiry or alert clears anything.

**Response latency and errors.** The transition's request waits for the first cleanup attempt (`delivery.ts:225`),
as hang-up and block do today. During a black-hole outage that is at most about 8 s per ended call (a 2 s probe when
provisioning is pending, then parallel RemoveParticipant, DeleteRoom and a probe, each `RPC_TIMEOUT_MS` 2 s,
`rooms/media.ts:16`, `97-106`, `214`). A withdrawal or unfriend ends at most one call; `setAccountStatus` ends one
per friend in turn. Clients use a request timeout above 10 s (T-023 consent sync, T-015). The answer is the normal
one (200 consent state; 204 admin), never 503 or 500: a post-commit cleanup error is caught (§1.1) and the row stays
for retry (A8, A8b).
Accepted gap (D-004): until LiveKit is reachable, already-connected audio of a non-cooperating client continues.
Cooperating clients close it on a best-effort basis: the initiator's app leaves at once (consent, unfriend), and the
friend's app leaves on `call.ended` or on its next `GET /v1/calls/:id` re-read (§4 Clients). If the event is dropped
and no re-read happens, the friend keeps hearing a suspended account until LiveKit recovers.

## 6. Acceptance tests

Bounds: "at once" means the end is in the **same commit** as the transition (bound 0, proven by A1c and A3c), the
end event reaches both connected test sessions ≤ 1 s after the response, a token request after the response is
refused, and a connected participant is removed by path `finish` ≤ 5 s after the commit (local threshold, as T-019 §6).

**Tier A: backend suite (`test:m1`, real Postgres, Redis and the compose LiveKit; maintenance and scan off unless
stated).** The suite's `Media` wraps real LiveKit and records deleted rooms (`backend.test.ts:74-88`). With
maintenance and scan off, "path `finish`" is observed as: the call's room is in `roomsDeleted` when the transition's
response resolves (only the request's own post-commit can have run `close()`). No production tag is needed in Tier A.
- A1 Withdrawal, accepted call: call `ended`; both sessions get `call.ended` `hangup`; the friend gets no
  `consent.updated`; one `room_cleanup` row, deleted when the response resolves; either token → `403 not_accepted`;
  response is the normal 200 state.
- A1c Same commit: a test hook throws a non-commit error in §1.1 after the call update (and, separately, after the
  `room_cleanup` insert): the consent row is still present and the call still `accepted`.
- A2 Withdrawal while ringing: callee → `declined`, caller → `cancelled`; payloads equal to the action route's; no
  extra push. A2b: a hook between §1.1 steps 2 and 4 lets the ring deadline pass: the PUT returns the normal 200, the
  consent row is gone, the call is `expired` with the normal `call.expired` and missed-call events.
- A3 Admin route `suspended` and separately `banned`, B in an accepted call with A and rung by C: both calls end with
  `ended`; B's sockets close; A's and C's tokens → `not_accepted`. Reactivation (`active`) ends nothing.
- A3b The shipped entry point (the admin route on its listener, with the bearer token), maintenance and scan off: both
  calls are `ended` and both rooms deleted when it returns 204; no scan pass ran. Wrong, missing or duplicated
  Authorization → 401, no change; unknown account → 404.
- A3c Same commit: a hook throws after the call update inside `setAccountStatus`: status still `active`, calls live.
- A4 Scan (one pass driven directly): each SQL edit (status, consent delete, `removed_at`, `blocks` insert,
  `declared_adult = false`) ends the call with `ended`; an eligible call in the same pass is untouched.
- A4b Scan bound: scan and maintenance on; the test `Media` makes `close()` and `probe()` sleep 2 s per call; five due
  `room_cleanup` rows exist. `UPDATE accounts SET status = 'suspended'` on a participant: the call is `ended` and
  `call.ended` delivered within 1.5 s. A second case holds one call's lock (a token mint with a 2 s probe): the other
  ineligible call still ends within 1.5 s, the held one within 1.5 s of the release.
- A5 Receive-calls off and quiet hours while ringing → `declined`; while accepted → call stays, token mints.
- A6 Races, each with a hook that pauses the first transaction after its locks: withdraw ×2, withdraw + block,
  suspend + withdraw, scan + withdraw: one state change, one cleanup row, one end event per session, normal responses.
  Hang-up case pinned: pause the withdrawal after commit, before its `cleanRoom`; the hang-up answers `503 internal`
  (`calls/routes.ts:307-308`, `341`; `rooms/media.ts:247-251`); release; the retried hang-up answers 200 `ended`;
  exactly one `call.ended` per session.
- A7 50 rounds of concurrent {withdraw, block, admin suspend, hang-up, token mint, scan} on one pair and a third
  account: no `40P01`, every round ends the call once.
- A7b Deterministic interleavings: (1) pause `setAccountStatus(B)` after it locks call B-C; start `lockCall` and a
  token mint on A-B; release: no `40P01`. (2) Pause `setAccountStatus(A)` and `setAccountStatus(B)` after their
  account locks (shared call A-B plus one other call each); release both: both complete, A-B ended once. (3) Pause
  `cleanRoom` holding call A-B (live stale repair); start `setAccountStatus(B)`; release: completes.
- A8 Outage: a room's `close()` fails (`failRoomClose`, `backend.test.ts:83`); the transition returns its normal
  response; the call is ended; the row stays across an app restart, `attempts` grows, `room_cleanup_stuck` fires at
  the suite's threshold (2, `backend.test.ts:72`), nothing is deleted with time; restore → the next retry completes.
- A8b Latency and errors: `close()` hangs 2 s per RPC: the PUT answers 200 within 10 s. A DB error injected in the
  post-commit `cleanRoom`: the committed withdrawal still answers 200 and the row stays for retry.
- A9 Token order (T-025.4): for each terminal state (ended by withdrawal, unfriend fixture by SQL, admin suspend, scan,
  block; declined; cancelled) the friend's token request answers `403 not_accepted`; for an expired ring
  `403 ring_expired`; never `no_mutual_consent`, `not_friends` or `suspended`.

**Tier B: real LiveKit (T-019.2 harness, own Compose project, admission evidence and removal-path recorder).**
Harness clients never act on events (non-cooperating), so only the server can remove them. Sweep, cleanup retry and
`room_started` held unless stated; the recorder tags the post-commit `cleanRoom` of a transition `finish` (added in
T-025.5). At least three trials per timed path; deltas only.
- B1 Withdrawal during two-way tone flow: last non-silent frame each direction ≤ t0 + 5 s, path `finish`, absence
  confirmed (T-019 T3 method).
- B2 Admin-route suspension of B during tone flow: same bounds, path `finish`.
- B3 SQL suspension during tone flow, scan on: same, ≤ one scan interval + 5 s.
- B4 Join races: (a) B's `participant_joined` held at the receiver until the transition commits, then released →
  denied, its removal item completes on absence. (b) The join check delayed **after its pre-lock probe** (never under
  the lock); A withdraws; the finish cleanup deletes R; release → deny on `ended`, removal item completes on absence,
  no `room_cleanup` row reopened as a stale repair, no CreateRoom sent.
- B5 Sweep released and running across the commit: one cleanup row, extra removal items complete, no error.
- B6 Repair row whose `stale_sid` equals the present room's SID when A withdraws: room closed, absence confirmed.
  B6b The present room has another SID: record whether it is closed by the immediate re-evaluation (`room_started` /
  `cleanup`) or only by the sweep; §2 and §9 must match the observed path.
- B7 Outage (T-019 T4 method): withdraw during tone flow; DB state committed, presence continues (the D-004 gap,
  reported, not failed), `room_cleanup_stuck` raised; restore → removal (path `cleanup`) within one retry + 5 s.
Not tested here: the unfriend route (its task reuses A1, A1c, A2, A6 and B1) and the moderation review workflow.

## 7. Phase 2 slices

Each PR ≤ about 400 changed lines including tests, one critical area, typecheck, lint, `test:m1`, repo gate and
required CI, fresh Astra and Opus reviews (CRITICAL). No new dependencies, no `packages/shared` edit. Start after
T-023 merges (spec).

| PR | Area | Content | Tests | Depends on | Est. lines |
|---|---|---|---|---|---|
| T-025.1 | calls | §1.1 helper with cleanup wrapper; §1.2 scan loop, config, `app.ts` wiring | A4, A4b | `main` | 300–350 |
| T-025.2 | consent | withdrawal calls §1.1; §1.3 ringing decline | A1, A1c, A2, A2b, A5, A6, A8, A8b | 25.1 | 300–350 |
| T-025.3a | safety | `setAccountStatus` in `safety/moderation.ts` | A3c, A7b | 25.1 | 200–250 |
| T-025.3b | safety | §1.4 admin listener, auth, config validation, README operator procedure | A3, A3b, A7 | 25.2, 25.3a | 300–400 |
| T-025.4 | rooms | token route answers by call state first (§4) | A9 | `main` | 80–120 |
| T-025.5 | tests | Tier B B1–B7 and the `finish` recorder tag | B1–B7 | 25.2, 25.3b, T-019.1d, 1e, 1f, 2a | 300–400 |

A9's unfriend case uses a SQL fixture plus the helper until the unfriend route exists. If T-014 changes the
call-settings write first, 25.2 rebases on it.

## 8. Open questions

- **OQ-1 (pending human question D-054). End reason for participant-initiated transitions.** Recommended: consent
  withdrawal and unfriend end an accepted call as `hangup` and a ringing call as `cancelled`/`declined` by role;
  moderation and scan use `ended` (as block). Alternative: `ended` everywhere. **Caveat (reviewer):** this hides the
  withdrawal only in the end event. `GET /v1/friendships/:id/call-consent` (`mutual: false`,
  `consent/routes.ts:67-75`) and a re-ring's `409 no_mutual_consent` (`calls/routes.ts:249-250`) already show
  non-mutual state by design, so `hangup` buys plausible deniability, not secrecy.
- **OQ-2 (pending human question D-055). Unfriend.** No route exists. In scope before beta, which task adds it, and
  what does the ex-friend see (recommended: as block for the friendship, no event; calls per §4)? It must call §1.1 in
  its transaction; T-025 does not add the route.
- **OQ-3 Moderation workflow.** The operator surface is now T-025.3b (§1.4, F-T-025-1). The moderation review
  workflow (report queue, escalation, preservation) stays in the pre-beta backlog (`tasks/M1-plan.md:117`) and needs a
  task id.
- **OQ-4** Optional comment-only `@yaarian/shared` change (§4 "Contract"): the orchestrator's call.

## 9. Risks

- **SQL edits** are unsupported (§1.4) and end calls within the §1.2 bound, not in the same commit; with the scan
  down, the sweep removes media but the DB call stays `accepted` until the deadline or a later transition.
- **Lock waits** (§3): transitions queue behind existing RPC holders; `setAccountStatus` can hold the target's lock for
  the sum of those holds, and join checks for the target's friends may fail closed (availability only).
- **Stale-SID path** (§2): one extra cleanup pass if T-019.1e re-evaluates at once; one inventory cycle if it defers to
  the sweep (B6b decides which). Never settled on a timer.
- **Delivery**: `call.ended` is best-effort; closure by cooperating clients relies on T-015's re-read (§4, §5).
- **D-004 outage gap** unchanged; revisit before beta with T-019's measured numbers.

## 10. Round-1 finding index (fix pass 1)

| Finding | Disposition | Where | Test |
|---|---|---|---|
| F-T-025-1 MAJOR | fixed: in-process admin route on a dedicated authenticated listener; README forbids SQL | §1, §1.4, §7 | A3, A3b |
| F-T-025-2 MAJOR | fixed: own scan loop, per-call isolation, detached cleanup, honest bound, scan-down behaviour | §1.2, §9 | A4b |
| F-T-025-3 | fixed: same-commit tests | §2, §6 | A1c, A3c |
| F-T-025-4 | fixed: helper never throws for call state | §1.1 | A2b |
| F-T-025-5 | fixed: delay after the pre-lock probe | §2, §6 | B4b |
| F-T-025-6 | fixed: consequence matches §3 step 2; requirement on T-019.1e; no `stale_sid` change | §2, §9 | B6, B6b |
| F-T-025-7 | fixed: all long holders and new waits named | §3 | A4b, A7b |
| F-T-025-8 | fixed: best-effort wording; T-015 re-read requirement | §4, §5 | (T-015) |
| F-T-025-9 | fixed: Tier A observes `roomsDeleted` at response; tag only in Tier B; A7 moved to 25.3b | §6, §7 | A1, A4 |
| F-T-025-10 | fixed: hang-up 503 then 200 pinned | §6 | A6 |
| F-T-025-11 | fixed: deterministic interleavings | §3, §6 | A7b |
| F-T-025-12 | fixed: per-state answers; own slice on `main` | §4, §7 | A9 |
| F-T-025-13 | fixed: latency bound and error handling | §1.1, §5 | A8b |
