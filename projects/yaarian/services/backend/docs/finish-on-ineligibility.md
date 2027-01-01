# T-025 Phase 1 · Ending calls at once on ineligibility (F-T-019-103)

> **Superseded in part by T-041 S5** (`tasks/T-041.md`, D-345, D-363 to D-368, D-379): S5 replaces §1.1 (the helper), §1.2
> (the scan) and §4 (what the other party's app sees, the token order included). Since S5a, `calls/end.ts` (`endLiveCall`)
> is the one way a call ends by hang-up, decline, cancel or block; after a block the other person gets what an ordinary
> end gives. D-379 changes D-054: a suspension or a ban ends a call the same way, as the act of the person concerned.
> The rows for them and for a block in the table of §1, and the mapping in §8, are rewritten to match.

Design only (D-049 item 3, 2026-12-19). Fix pass 1 (`tasks/T-025.fix1.md`; round-1 index in §10). Fix pass 2
(`tasks/T-025.fix2.md`, D-064; index in §11). Written against `origin/main` c4e3aea (backend source, migrations and
`shared/` are unchanged since e30faaf, so every line number holds on both). Governing rules: PROJECT.md product rules
(consent is private, revoking is silent; block; suspension and ban), D-004 (media termination, accepted outage gap),
D-001 (nothing is settled on a timer), D-054 and D-055 (end reasons, unfriend). Companion to `join-check.md` (T-019):
its §4.5 sweep stays the last backstop, never the primary path. Decisions and open questions are in §8. Paths are
relative to `services/backend/src/`; `shared/` means `packages/shared/src/`; migrations are in
`services/backend/migrations/`.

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
| Unfriend | `DELETE /v1/friendships/:id` | T-027 (`safety/unfriend.ts`) (D-055, D-061, D-080) | `endLiveCall`: as the remover's hang-up | `endLiveCall`: `declined` (callee) or `cancelled` (caller) |
| Suspension, ban, reactivation | no route or script writes `accounts.status` (`001_core.sql:9`); only tests do, by SQL (`backend.test.ts:1951`) | T-025.3a `setAccountStatus`; T-025.3b operator entry point (§1.4) | `endLiveCall`: as that person's hang-up (D-379) | `endLiveCall`: as that person's `declined` (callee) or `cancelled` (caller) |
| Direct SQL edit (status, `declared_adult`, `blocks`, restriction, kind switch) | none | T-041 S5c1 loop (`calls/must-end.ts`), in place of the scan of §1.2 | `endLiveCall`: as the hang-up of the person concerned (a switch: `ended`) | `endLiveCall`: as their `declined` or `cancelled` |
| Block | `POST /v1/blocks` | T-041 S5a (`safety/routes.ts`) | `endLiveCall`: as the blocker's hang-up (D-345) | `endLiveCall`: as the blocker's `declined` or `cancelled` |
| Receive-calls off, quiet hours | `PUT /v1/me/call-settings` (`consent/routes.ts:115-124`); quiet hours also start by clock | T-025.2 (ringing only) | **not ended** (§1.3) | callee's own ringing calls: `declined` |

Other moderation inputs (an age-assurance failure, account deletion, a `declared_adult` correction) are account
deactivations: they go through `setAccountStatus` or call §1.1 in their own transaction. Warm-up is never revoked.

### 1.1 The helper (`calls/`)

`endIneligibleCalls(db, deliver, services, scope, initiator)`: `scope` is a pair `{a, b}` or one account;
`initiator` is the participant whose own action caused the transition, or `null` (moderation, scan). The caller
already holds the scope's account lock(s) (§3). **It never throws for call state**: every state edge case ends in a
terminal state and the caller's normal response. It:

1. `SELECT * FROM calls WHERE state IN ('ringing','accepted') AND <scope> ORDER BY id COLLATE "C" FOR UPDATE`, one
   statement, so the rows are locked in ascending id order, as `lockAccounts` does for accounts (`db.ts:58`; call ids
   are `text`, `001_core.sql:69`). At most one per pair (`active_call_pair`, `001_core.sql:78-79`); an account can
   have one per friend. Under READ COMMITTED a row that another transaction ended while this one waited no longer
   matches `state IN (…)` after the wait and is skipped. This order is mandatory for every statement that locks
   more than one call row and may wait (F-T-025-201, §3).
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

Post-commit cleanup for these calls is wrapped: an error from `cleanRoom` (DB or RPC) is caught, logged as the fixed
code `ineligible_cleanup_failed` and leaves the row for `retryRoomCleanup`; it never changes the transition's response
(§5).

**Cleanup concurrency (F-T-025-202).** Today each `queueRoomCleanup` registers its own `deliver.required` action
(`rooms/media.ts:234-236`) and `change()` awaits those actions one after another (`delivery.ts:213-216`), so N ended
calls would be cleaned serially. The helper therefore passes `finishCall` and `expireCall` a collecting `deliver`
whose `required` appends to a local list (events still go to the caller's `deliver`); after step 4 it registers
**one** `deliver.required` action that runs the collected `cleanRoom`s, each wrapped as above:
- Pair scope (consent, unfriend): at most one call, so one `cleanRoom`, exactly as hang-up and block today. The scan
  (also a pair scope) runs that one action detached through the limiter below, never awaited (§1.2).
- Account scope (`setAccountStatus`): at most `INELIGIBLE_CLEANUP_CONCURRENCY` (default 4) `cleanRoom`s in flight,
  through one process-wide limiter shared with the scan's detached cleanups (§1.2). Each in-flight `cleanRoom` holds a
  pool connection across its RPCs (`rooms/media.ts:210-230`; pool default max 10, `app.ts:44`), so the limiter caps
  ineligibility cleanup at 4 connections in total. A moderation cleanup waits for a slot; the scan never waits (§1.2).
No change to `finishCall`, `queueRoomCleanup` or `cleanRoom`. The bound for N calls is in §5.

### 1.2 Backstop scan (`calls/`, own loop)

`finishIneligibleCalls(services)` runs on **its own interval** (`INELIGIBLE_SCAN_INTERVAL_MS`, default 1000), not in
the serial maintenance chain (`app.ts:106-116`), whose passes are skipped while one runs (`app.ts:107`) and are held
up by RPC-bound steps (`retryRoomCleanup`, `prepareRoom` probes). A tick starts only after the previous one finished.
Each tick: one indexed query for up to 25 live calls where either account is not `active` or not `declared_adult`,
the friendship is removed, a block exists either way, or mutual consent is missing (the VoIP recheck's predicate,
`calls/routes.ts:208-221`), **in `id COLLATE "C"` order after an in-memory cursor** (the last id the previous tick
attempted; it wraps to the start when a tick returns fewer than 25), so calls that fail every tick cannot keep later
ones out (F-T-025-101). Each call is ended in its own transaction (`lockCall`, `calls/routes.ts:41-50`, then §1.1
with `scope = {caller, callee}`, `initiator = null`) under `SET LOCAL lock_timeout` (`INELIGIBLE_SCAN_LOCK_TIMEOUT_MS`,
default 1000). A lock timeout or error skips only that call (fixed code `ineligible_scan_skipped`, one line per tick
with the count) and it is retried on a later tick. The scan awaits each commit, **not** the cleanup: post-commit
`cleanRoom` runs detached through the shared `INELIGIBLE_CLEANUP_CONCURRENCY` limiter (§1.1, default 4), tracked for
shutdown like `maintenance` (`app.ts:120-122`); with no free slot it does not wait, and the row stays due (default
`retry_at = clock_timestamp()`, `004_call_media.sql:12`) for `retryRoomCleanup`. The scan makes no RPC before commit
and never settles a provisioning or cleanup record (D-001).

**Bound** (best effort; a backstop, not a guarantee; F-T-025-101). Calls in a tick are processed serially. A SQL-only
transition's call is `ended` and its events are enqueued within: the wait for the next tick (≤ one interval, or the
rest of a running tick) + the waits of the calls ahead of it in its tick (each ≤ the 1 s lock timeout, or ≤ the 2.5 s
pool connection timeout, `app.ts:44`, when the pool is exhausted) + its own lock wait. Its own wait succeeds only in a
gap of at least the holder's remaining hold: `lockCall` takes both account locks first (`calls/routes.ts:46-47`), so
a holder on **another** call of the same account also blocks it (a token mint on B-C holds B's lock across a 2 s probe,
`rooms/routes.ts:29`, `55`; up to 20 mints per window, `limits.ts:6`). Its end time then depends on that holder
pattern, not on a fixed number; meanwhile token mint and the join check refuse it on relationship state. The bound
holds during a LiveKit outage only through these terms (RPC holders hold longer). Removal: path `finish` when a slot
is free, else `cleanup`. **Scan down** (loop failing; logged once per failed tick as the fixed code
`ineligible_scan_failed`): the DB call stays `accepted` and no `call.ended` is sent, but token mint and the join check
still refuse on relationship state (`rooms/routes.ts:33-38`; `join-check.md` §2 step 4d), the T-019 sweep removes
connected participants within one inventory cycle (§4.5), and the duration deadline still ends the call.

**Log codes (F-T-025-104).** `createLogging` writes an error field only for codes in its allowlist (`logging.ts:9`)
and a route only if registered through `onRoute` (`app.ts:64`, `logging.ts:33`); an unknown code alone writes nothing.
T-025.1 adds `ineligible_scan_failed`, `ineligible_scan_skipped` and `ineligible_cleanup_failed` to that allowlist,
and T-025.3b registers the admin listener's route with the same logging (§1.4), each with a log-capture test (§6).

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
- **Required in T-025.3b's PR (F-T-025-103, listed for its slice brief).** These replace the vague parts above:
  1. TLS outside development and test, as the webhook listener (`join-check.md` §1, lines 16-17); the threat model
     assumes TLS (`docs/threat-model.md:38`).
  2. Startup rule, as `join-check.md` §1 (lines 19-26): any deployment environment other than `development` and
     `test` refuses to start without `ADMIN_LISTEN_PORT`, an explicit `ADMIN_LISTEN_HOST` and `ADMIN_API_TOKEN`, so a
     deploy can never fall back silently to SQL plus the scan. "Refuses a public bind" is dropped: code cannot tell a
     private wildcard bind from a public one; private ingress is the operator's network control, stated in the README.
  3. Secret: from config like `LIVEKIT_API_SECRET` (`config.ts:30`, at least 32 characters outside local
     development); rotation is a restart with the new token, documented; the README's `curl` reads the header from a
     file (`-H @file`), never from argv or shell history.
  4. Exactly one Authorization header, checked on `rawHeaders` (Node keeps only one duplicate in `headers`).
  5. Accountability: each 204 writes an audit row in the database (opaque account id, old and new status, time),
     never in logs; its retention is set in the slice brief.
  6. A threat-model entry for the new operator principal that can change asset 4 (`docs/threat-model.md:12`, trust
     boundaries at lines 15-28), in the same PR (human merges).
  Test A3d (§6). If this pushes T-025.3b over about 400 lines, items 5 and 6 become T-025.3c.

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
- **Concurrent moderators** (suspensions of several accounts that share calls): each holds only its target's account
  lock and takes its calls in the one global call order (§1.1 step 1); no cycle (§3, A7b(2)).
- **Ring-expiry worker** (`expireRingingCalls`, `calls/routes.ts:106-119`): it skips a ringing call a transition holds
  (`SKIP LOCKED`, line 111), and a transition that waits on a call the worker holds finds it `expired` and skips it
  (§3; A2c).

## 3. Idempotency and lock order

Global order, unchanged from T-016/T-019: **account rows (`lockAccounts`, ascending `id COLLATE "C"`, `db.ts:56-61`)
→ friendship, consent and block rows → call row → `room_cleanup` / `room_provisioning` rows**. Existing holders:
`lockCall` (accounts then call, `calls/routes.ts:46-47`); block (`safety/routes.ts:35-50`); consent PUT
(`lockActiveFriendship` → `lockAccounts`, `friends.ts:59-73`). New holders:
- Consent withdrawal and unfriend already hold both accounts (`lockActiveFriendship`); §1.1 adds the call lock.
- `setAccountStatus` locks **only the target account**, updates status, then §1.1 with `scope = account`: all the
  target's live calls in one statement in ascending `id COLLATE "C"` order (§1.1 step 1), without the peers' account
  locks. No new call can appear: ringing and accepting need the target's lock (`calls/routes.ts:245`, `299`). Taking a
  peer's account lock after a call lock would invert the order; A7b(1) pins that it does not.
- The scan takes `lockCall` per call (pair order); `cleanRoom` (call then cleanup lock, no accounts,
  `rooms/media.ts:197-200`) is unchanged.
- Exception (F-T-025-204): the ring-expiry worker locks up to 25 ringing calls directly, without account locks
  (`calls/routes.ts:107-113`), but with `FOR UPDATE SKIP LOCKED` (line 111), so it never waits for a call row; after
  that it only inserts its own calls' `room_cleanup` rows (line 115). It can hold call locks but never closes a cycle.

**Deadlock argument (F-T-025-201), for any number of concurrent moderators, scans and requests.** One total order:
accounts by `id COLLATE "C"` → friendship, consent and block rows → calls by `id COLLATE "C"` → each call's own
`room_cleanup` / `room_provisioning` rows (keyed by `call_id`, taken only after that call's row,
`rooms/media.ts:197-199`, `235`). Every holder acquires in that order and every wait is for a lock later in it than
all locks the waiter holds: `lockAccounts` sorts in one statement (`db.ts:58`); `lockCall`, block, consent and
unfriend lock at most one call row, after their accounts (`calls/routes.ts:46-47`, `253`; `safety/routes.ts:47-50`);
`setAccountStatus` holds one account, then its calls in one sorted statement, then those calls' own rows; `cleanRoom`
takes one call, then that call's rows; the expiry worker never waits for a call row. A wait-for cycle would need some
transaction to wait for a lock earlier in the order than one it holds, so there is none. Example (A7b(2)): with live
A-B, B-C and C-A, suspensions of A, B and C each hold only their own account; they request call locks in the same
order, so at every moment at least one of them waits for nothing and commits; the others then find those calls `ended`, skip
them (§1.1 step 1) and commit. Two moderators on the same account serialize on its account lock. (Before this pass
the order of the call locks was unspecified, and three such suspensions could wait on each other until PostgreSQL
aborted one with `40P01`, leaving that account active and its other calls live.)

**Lock budget** (`join-check.md` §2 step 3, §8). Transitions add no RPC under any lock, but they wait behind existing
holders that do: the token route (`lockCall` across a 2 s probe, `rooms/routes.ts:29`, `55`), `prepareRoom`
(`calls/routes.ts:158`, `164`), `POST /v1/calls` (both account locks across `occupied()`, `calls/routes.ts:245`,
`258`; up to two 2 s RPCs, `rooms/media.ts:88-96`) and `cleanRoom` during a live-call stale repair (several 2 s RPCs,
`rooms/media.ts:16`). New waits: a withdrawal holds both accounts while waiting ≤ one such hold for the call lock;
`setAccountStatus` holds the target's lock while waiting for its call locks in sorted order (the sum of the holds in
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

| Transition | Accepted: authorised sessions get | Ringing: authorised sessions get | Response to the initiator |
|---|---|---|---|
| Consent withdrawal by X | `call.ended`, `hangup` (as if X hung up) | X caller: `call.cancelled`; X callee: `call.declined` | the normal consent state (200), never 409 or 503 |
| Unfriend by X | same as consent withdrawal (D-054, D-080) | same | the unfriend route's normal response |
| Suspension or ban of X | the friend's sessions: `call.ended`, `ended` (as block and duration end); X's sockets close, no event | the friend's: `call.ended`, `ended` (as block); X's close | admin route 204 (§1.4) |
| SQL edit (scan) | `call.ended`, `ended` (a deactivated side's sockets close, no event) | `call.ended`, `ended` | n/a |

- No `consent.updated` reaches the friend; a withdrawal does not touch the friendship. A deactivated account's sockets
  are closed by the trigger (`005_session_revocation.sql:22-23`, `auth/revocations.ts:41`) and it drops out of the
  friend's list (`friends.ts:200`), as today; `ended` does not tell block, suspension, ban or deletion apart.
- **The deactivated account gets no end event (F-T-025-203).** Every socket send re-authenticates after commit
  (`delivery.ts:291`, through `delivery.ts:263-266`) against active accounts only (`auth/routes.ts:27-32`), and a
  failure closes the socket without sending (`delivery.ts:296-299`). Delivery assertions for moderation are therefore
  scoped to the remaining authorised sessions (the friend's); for the deactivated account the tests expect the close.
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
  D-054 (a) decided a comment-only change documenting this mapping (the `CallEndReason` comment and `signaling.ts`
  delivery rules); it is orchestrator-owned under the interface lock, not part of a T-025 slice.

## 5. LiveKit unreachable (D-004, D-001)

The transition calls no RPC before commit, so an outage cannot delay its commit or roll it back: the call is in its
terminal state and the `room_cleanup` row exists in the same commit. Post-commit `cleanRoom` fails; the row backs off
(cap 30 s), raises `room_cleanup_stuck` at the configured attempts or age (`rooms/media.ts:185-195`), survives
restarts and is retried until confirmed absence with no pending provisioning. Token mint is refused at once (state
check). A join is denied when the join check runs, but its removal (`join-check.md` §1 fail-closed) cannot complete
while admin RPCs fail. No timer, token expiry or alert clears anything.

**Response latency and errors.** The transition's request waits for the first cleanup attempt (`delivery.ts:225`),
as hang-up and block do today. One `cleanRoom` (time `T_close`) is up to four sequential RPC rounds: a probe when
provisioning is pending (`rooms/media.ts:212-215`), RemoveParticipant for all identities in parallel, DeleteRoom, and
a confirming probe (`rooms/media.ts:97-106`). During a black-hole outage each round hits `RPC_TIMEOUT_MS` 2 s
(`rooms/media.ts:16`), so `T_close` ≤ about 8 s. A withdrawal or unfriend ends at most one call: ≤ 8 s, and clients
use a request timeout above 10 s (T-023 consent sync, T-015). The answer is the normal one (200 consent state; 204
admin), never 503 or 500: a post-commit cleanup error is caught (§1.1) and the row stays for retry (A8, A8b).

**Bound for N live calls of a moderated account (F-T-025-202).** `setAccountStatus` cleans with at most k =
`INELIGIBLE_CLEANUP_CONCURRENCY` (4) in flight (§1.1). Room i (1-based, in id order) has its removal requests sent by
commit + (⌈i/k⌉ − 1) × `T_close` + W and its removal done by commit + ⌈i/k⌉ × `T_close` + W, where W ≤ one `T_close`
is the wait for slots held by scan cleanups (0 when no SQL edit is being swept). The last room is i = N.
- Healthy LiveKit, which the §6 5 s bound assumes: the last room is removed by commit + 5 s while ⌈N/k⌉ × `T_close`
  + W ≤ 5 s. With local LiveKit (`T_close` well under 1 s) that covers any realistic N; with the B2 injected delay of
  600 ms per RPC round (`T_close` = 1.8 s, W = 0) it covers N ≤ 8. Tests state N (A3b: 1; A4e: 6; B2: 5; so only
  in A4e and B2 is the last room in the second wave).
- Outage: the 204 returns after (⌈N/k⌉ + 1) × 8 s at most; the README's `curl` uses `--max-time 60` (N ≤ 24) and a
  timeout changes nothing (the commit stands; the rows are retried).
- Beyond the bound (large N or slow LiveKit), every room still gets removed, later; listed in §9. Serial cleanup was
  rejected: it would put the last of N rooms at N × `T_close` (the round-3 finding).
Accepted gap (D-004): until LiveKit is reachable, already-connected audio of a non-cooperating client continues.
Cooperating clients close it on a best-effort basis: the initiator's app leaves at once (consent, unfriend), and the
friend's app leaves on `call.ended` or on its next `GET /v1/calls/:id` re-read (§4 Clients). If the event is dropped
and no re-read happens, the friend keeps hearing a suspended account until LiveKit recovers.

## 6. Acceptance tests

A person has at most one live call (migration 027), which is newer than this list. A3, A3b and A4c are restated for it.
A set-up elsewhere in this document that puts one person into several live calls (A4e, A7, A7b, B2) cannot be stored as written.

Bounds: "at once" means the end is in the **same commit** as the transition (bound 0, proven by A1c and A3c), the
end event reaches every still-authorised connected test session ≤ 1 s after the response (both participants', except
a deactivated account's, whose sockets close instead, §4), a token request after the response is refused, and a
connected participant is removed by path `finish` ≤ 5 s after the commit in **every** room the transition ended,
the last included, for the N stated in each test (local threshold, as T-019 §6; the N-call bound is in §5).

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
- A2c Ring-expiry worker race (F-T-025-204): (1) pause the withdrawal after its call lock on a ringing call, cross the
  deadline, run `expireRingingCalls`: it skips the row; release: the helper expires it (step 2), one `call.expired`,
  one missed-call push, no decline or cancel. (2) Pause the worker after its UPDATE, before commit; start the
  withdrawal; release the worker: the consent delete commits, one expiry, one `room_cleanup` row, no decline or cancel.
- A3 Admin route `suspended` and separately `banned`, in two set-ups: B in an accepted call with A, and B rung by C.
  The call ends as B's act (D-379): with A `ended`, and A gets `call.ended`; C's ring `declined`, and C gets
  `call.declined`. B's sockets close without them (§4); the other person's token → `not_accepted`. Reactivation
  (`active`) ends nothing.
- A3b The shipped entry point (the admin route on its listener, with the bearer token), maintenance and scan off, B in
  one accepted call: it is `ended` and its room is in `roomsDeleted` when the route returns 204; no scan pass ran. With
  the test `Media` delaying `close()` by 1.8 s, the 204 arrives within 1.8 s + 1 s = 2.8 s. Wrong, missing or duplicated
  Authorization → 401, no change; unknown account → 404.
- A3d Admin trust boundary (T-025.3b, F-T-025-103; §1.4 list): the public app answers 404 to
  `POST /internal/admin/account-status` even with a valid token; staging and production without the admin config
  fail startup, a token under 32 characters fails config; two Authorization headers (checked on `rawHeaders`) → 401;
  each 204 writes one audit row; a 401 writes one log line with the admin route and a fixed code (F-T-025-104).
- A3c Same commit: a hook throws after the call update inside `setAccountStatus`: status still `active`, calls live.
- A4 Scan (one pass driven directly): each SQL edit (status, `blocks` insert, `declared_adult = false`) ends the call
  as the act of the person concerned: an accepted call `ended`, a ring `declined` or `cancelled`. A consent delete or
  `removed_at` alone ends nothing (D-147); an eligible call in the same pass is untouched.
- A4b Scan bound: scan and maintenance on; the test `Media` makes `close()` and `probe()` sleep 2 s per call; five due
  `room_cleanup` rows exist. `UPDATE accounts SET status = 'suspended'` on a participant: the call is `ended` and
  `call.ended` delivered within 1.5 s. A second case holds one call's lock (a token mint with a 2 s probe) and makes a
  second, ineligible call that shares **no** account with the held one, placed after it in scan order: the other call
  ends within one interval + one lock timeout + 0.5 s (2.5 s), the held one within one interval + 0.5 s of the release
  (F-T-025-101: the earlier 1.5 s depended on an unstated order).
- A4c Shared-account holder (F-T-025-101): B in an accepted call with A, and an ended call B-C; a hook holds
  `lockCall(B-C)` for 2 s, releases and retakes it at once, three times; insert a block of A against B by SQL (a consent
  delete alone ends nothing, A4): A-B ends within one interval + 0.5 s of the last release, and mint on A-B is refused
  throughout. (`lockCall` takes the account keys shared, so this holder no longer delays A-B.)
- A4d Rotation: 30 ineligible calls; a hook makes the first 25 in scan order throw on every pass: calls 26–30 end
  within two ticks.
- A4e Bounded cleanup (F-T-025-202, T-025.1): the helper with an account scope over N = 6 live calls, test `Media`
  `close()` delayed 1 s and counting calls in flight: never more than 4 in flight; all six rooms, the last included,
  deleted when `change()` resolves, within ⌈6/4⌉ × 1 s + 0.5 s.
- A4f Log codes (F-T-025-104): a hook breaks the scan query: each failed tick writes one `ineligible_scan_failed`
  line to the captured log; a skipped call writes `ineligible_scan_skipped`; A8b's injected cleanup error writes
  `ineligible_cleanup_failed`.
- A5 Receive-calls off and quiet hours while ringing → `declined`; while accepted → call stays, token mints.
- A6 Races, each with a hook that pauses the first transaction after its locks: withdraw ×2, withdraw + block,
  suspend + withdraw, scan + withdraw: one state change, one cleanup row, one end event per authorised session,
  normal responses. Suspend + withdraw is pinned for each order (F-T-025-102): suspension of B first → A's consent
  PUT answers `404 not_found` (`friends.ts:69-71`), B's answers 401 (`friends.ts:64`), the consent row is unchanged and
  there is no second end event; withdrawal first → the admin route answers 204 and each authorised session got one
  end event.
  Hang-up case pinned: pause the withdrawal after commit, before its `cleanRoom`; the hang-up answers `503 internal`
  (`calls/routes.ts:307-308`, `341`; `rooms/media.ts:247-251`); release; the retried hang-up answers 200 `ended`;
  exactly one `call.ended` per session.
- A7 50 rounds of concurrent {withdraw, block, admin suspend of each pair member and of the third account, hang-up,
  token mint, scan} on one pair and a third account that has live calls with both: no `40P01`, every round ends each
  call once.
- A7b Deterministic interleavings: (1) pause `setAccountStatus(B)` after it locks call B-C; start `lockCall` and a
  token mint on A-B; release: no `40P01`. (2) Concurrent moderators (F-T-025-201; replaces the two-account case):
  four accounts with live A-B, B-C, C-A and A-D; pause `setAccountStatus` of A, B and C after their account locks,
  before call acquisition; release all three together, in each of the six release orders, ten rounds each: all three
  commit, every call is `ended` exactly once (one `room_cleanup` row, one `call.ended` per authorised session), no
  `40P01`, and `deadlocks` in `pg_stat_database` for the test database is unchanged. Ordered acquisition is checked
  directly, since the cycle cannot be forced once the order is fixed: an outside connection holds A's lowest-id live
  call; `setAccountStatus(A)` blocks; from a third connection `FOR UPDATE NOWAIT` on each of A's other live calls
  succeeds (and is released at once), so A locks nothing above the call it waits for. (3) Pause `cleanRoom` holding
  call A-B (live stale repair); start `setAccountStatus(B)`; release: completes.
- A8 Outage: a room's `close()` fails (`failRoomClose`, `backend.test.ts:83`); the transition returns its normal
  response; the call is ended; the row stays across an app restart, `attempts` grows, `room_cleanup_stuck` fires at
  the suite's threshold (2, `backend.test.ts:72`), nothing is deleted with time; restore → the next retry completes.
- A8b Latency and errors: `close()` hangs 2 s per RPC: the PUT answers 200 within 10 s. A DB error injected in the
  post-commit `cleanRoom`: the committed withdrawal still answers 200 and the row stays for retry.
- A9 Token order (T-025.4): for each terminal state (ended by withdrawal, unfriend fixture by SQL, admin suspend, scan,
  block; declined; cancelled) the friend's token request answers `403 not_accepted`; for an expired ring
  `403 ring_expired`; never `no_mutual_consent`, `not_friends` or `suspended`. T-025.4 depends only on `main`, where
  a withdrawal leaves the call accepted (`consent/routes.ts:91`), so it builds every case with a SQL fixture: the
  call's state set to `ended`, `declined`, `cancelled` or `expired` and the relationship made ineligible to match
  (consent row deleted, block row, `status = 'suspended'`, `removed_at`). T-025.1 (scan), T-025.2 (withdrawal) and
  T-025.3b (admin) each re-run their case on the real path (F-T-025-102).
- Existing tests that change (F-T-025-206). T-025.4: `backend.test.ts:679-680` and `733-734` expect `not_friends`
  for a call the block has already ended (`safety/routes.ts:52-56`); they become `403 not_accepted`, and the
  concurrent mint at `729-733` allows 200 (before the block) or `not_accepted` (after it). T-025.2: the withdrawal at
  `backend.test.ts:674` now ends call `next`, so line 675 expects `not_accepted` once T-025.4 is in (still
  `no_mutual_consent` before it, since consent is off). Re-enabling consent (676) does not revive the call, so T-025.2
  rings and accepts a **fresh** call after line 676, before the block (677-678), so the block still ends a live call
  in both directions and both tokens are refused. The accepted-state relationship checks at
  `backend.test.ts:1927-1961` (a forced accepted call and SQL edits, scan off) are kept unchanged: with the scan off
  the call stays `accepted` and still reaches the relationship reasons.

**Tier B: real LiveKit (T-019.2 harness, own Compose project, admission evidence and removal-path recorder).**
Harness clients never act on events (non-cooperating), so only the server can remove them. Sweep, cleanup retry and
`room_started` held unless stated. Path `finish` is **inferred** as in Tier A (F-T-025-102): with those three held,
only the transition's own post-commit `cleanRoom` can remove; no production tag, so T-025.5 stays tests-only and
touches no `rooms/` code. A test that releases one of them (B3, B5, B6b, B7) records the path from which removal ran.
At least three trials per timed path; deltas only.
- B1 Withdrawal during two-way tone flow: last non-silent frame each direction ≤ t0 + 5 s, path `finish`, absence
  confirmed (T-019 T3 method).
- B2 Admin-route suspension of B during tone flow, N = 5 (B in five accepted calls, every peer publishing): each
  successful RemoveParticipant, DeleteRoom and ListRooms response delayed 600 ms at the admin proxy (below
  `RPC_TIMEOUT_MS`), the per-room removals still parallel (`rooms/media.ts:97-99`): in **every** room, the fifth
  (second-wave) one included, last non-silent frame each direction ≤ commit + 5 s (§5: ⌈5/4⌉ × 1.8 s = 3.6 s), path
  `finish`. Repeat for ban.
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
Not tested here: the unfriend route (T-027 slice 2 reuses A1, A1c, A2, A6 and B1, and also asserts that both consent
rows go in the same commit as the friendship removal and the call end, D-055, D-080) and the moderation review
workflow.

## 7. Phase 2 slices

Each PR ≤ about 400 changed lines including tests, one critical area, typecheck, lint, `test:m1`, repo gate and
required CI, fresh Astra and Opus reviews (CRITICAL). No new dependencies, no `packages/shared` edit. Start after
T-023 merges (spec).

| PR | Area | Content | Tests | Depends on | Est. lines |
|---|---|---|---|---|---|
| T-025.1 | calls | §1.1 helper (sorted call locks, collecting `deliver`, shared cleanup limiter, wrapper); §1.2 scan loop with cursor; log codes; config, `app.ts` wiring | A4, A4b, A4c, A4d, A4e, A4f, A9 (scan case) | `main` | 350–400 |
| T-025.2 | consent | withdrawal calls §1.1; §1.3 ringing decline; existing token test at `backend.test.ts:674-680` | A1, A1c, A2, A2b, A2c, A5, A6, A8, A8b, A9 (withdrawal case) | 25.1 | 300–350 |
| T-025.3a | safety | `setAccountStatus` in `safety/moderation.ts` | A3c, A7b | 25.1 | 200–250 |
| T-025.3b | safety | §1.4 admin listener, auth, config validation, README operator procedure, §1.4 list items 1–6 (5–6 may split to 25.3c) | A3, A3b, A3d, A7, A9 (admin case) | 25.2, 25.3a | 300–400 |
| T-025.4 | rooms | token route answers by call state first (§4); existing token tests at `backend.test.ts:679-680`, `729-734` | A9 (SQL fixtures) | `main` | 80–120 |
| T-025.5 | tests | Tier B B1–B7, path inferred (no tag) | B1–B7 | 25.2, 25.3b, T-019.1d, 1e, 1f, 2a | 300–400 |

A9's unfriend case uses a SQL fixture plus the helper until T-027's route exists. If T-014 changes the call-settings
write first, 25.2 rebases on it. If T-025.1's tests push it over about 400 lines, A4c, A4d and A4f move to a
tests-only T-025.1b on the same area.

## 8. Decisions and open questions

- **OQ-1 closed by D-054 (a)** (F-T-025-205). Consent withdrawal and unfriend end an accepted call as `hangup` and a
  ringing call as `cancelled`/`declined` by role. **Since D-379 (T-041 S5)** a suspension, a ban and a block end the
  call the same way, by the role of the person concerned (the blocker for a block); `ended` is left for a cause that
  concerns nobody. This replaces "suspension, ban and the scan use `ended`" and the §4 mapping. Caveat kept: it hides the withdrawal only in the end event; `GET /v1/friendships/:id/call-consent`
  (`mutual: false`, `consent/routes.ts:67-75`) and a re-ring's `409 no_mutual_consent` (`calls/routes.ts:249-250`)
  already show non-mutual state by design, so `hangup` buys plausible deniability, not secrecy.
- **OQ-2 closed by D-055 (a)**, with D-061 and D-080. Unfriend is built before beta as T-027: it deletes the
  friendship and both consents and ends any live call through this helper (`endIneligibleCalls`) in the same
  transaction; the ex-friend gets no event beyond that call's end. D-061: T-027 DQ-1 to DQ-3 are all (a) (chat kept
  server-side but unreachable, re-request allowed, no event to the unfriender's other sessions). D-080: a call live at
  the moment of an unfriend ends per D-054 (accepted: `hangup`; ringing: `cancelled`/`declined`), and T-027's U5
  covers everything except that call's end. T-027 slice 2 waits for T-025.1 on `main`. T-025 does not add the route.
- **OQ-3 Moderation workflow.** The operator surface is now T-025.3b (§1.4, F-T-025-1). The moderation review
  workflow (report queue, escalation, preservation) stays in the pre-beta backlog (`tasks/M1-plan.md:117`) and needs a
  task id.
- **OQ-4 closed by D-054 (a):** the comment-only `@yaarian/shared` change is decided and orchestrator-owned (§4
  "Contract").

## 9. Risks

- **SQL edits** are unsupported (§1.4) and end calls within the §1.2 bound, not in the same commit; with the scan
  down, the sweep removes media but the DB call stays `accepted` until the deadline or a later transition.
- **Lock waits** (§3): transitions queue behind existing RPC holders; `setAccountStatus` can hold the target's lock for
  the sum of those holds, and join checks for the target's friends may fail closed (availability only).
- **Scan bound** (§1.2): best effort; a call whose accounts are held repeatedly by another call's holders, or a full
  pool, delays its end by an amount set by that pattern. Mint and the join check still refuse it.
- **Moderation cleanup for many calls** (§5): the 5 s removal bound holds only while ⌈N/4⌉ × `T_close` + W ≤ 5 s;
  beyond that the last rooms are removed later, never skipped. Revisit k with T-019's measured RPC times.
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

## 11. Round-3 finding index (fix pass 2, D-064)

| Finding | Disposition | Where | Test |
|---|---|---|---|
| F-T-025-201 MAJOR | fixed: one global call order (`ORDER BY id COLLATE "C"`, one statement) for every multi-call lock; deadlock argument restated for concurrent moderators | §1.1 step 1, §2, §3 | A7b(2), A7 |
| F-T-025-202 MAJOR | fixed: one cleanup action per transition, at most 4 `cleanRoom`s in flight (shared limiter); bound for N calls; last room tested | §1.1, §5, §6, §9 | A4e (N = 6), B2 (N = 5) |
| F-T-025-203 | fixed: delivery scoped to authorised sessions; deactivated account expects the close | §4, §6 | A3 |
| F-T-025-204 | fixed: ring-expiry worker in the lock analysis | §2, §3 | A2c |
| F-T-025-205 | fixed: OQ-1, OQ-2, OQ-4 closed (D-054, D-055, D-061, D-080) | §1, §4, §8 | (T-027) |
| F-T-025-206 | fixed: changed token tests named, fresh block call, 1927-1961 kept | §6, §7 | A9 |
| F-T-025-101 | fixed: scan order and rotation, honest best-effort bound, A4b second case corrected | §1.2, §6, §9 | A4b, A4c, A4d |
| F-T-025-102 | fixed: A9 SQL fixtures in 25.4 and real-path re-runs; no Tier B tag; A6 orders pinned | §6, §7 | A9, A6, B1–B7 |
| F-T-025-103 | listed for the T-025.3b brief: TLS, startup rule, secret and rotation, `rawHeaders`, audit row, threat-model entry | §1.4, §7 | A3d |
| F-T-025-104 | fixed: named codes, allowlist and route registration requirement | §1.1, §1.2, §1.4 | A4f, A3d |
