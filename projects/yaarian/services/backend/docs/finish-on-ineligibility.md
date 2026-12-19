# T-025 Phase 1 · Ending calls at once on ineligibility (F-T-019-103)

Design only (D-049 item 3, 2026-12-19). Written against `origin/main` b82bd42. Governing rules: PROJECT.md product
rules (consent is private, revoking is silent; block; suspension and ban), D-004 (media termination, accepted outage
gap), D-001 (nothing is settled on a timer). Companion to `join-check.md` (T-019), whose §4.5 sweep stays the
backstop; this design makes the sweep a backstop only, never the primary path. Open questions are in §8.
Paths are relative to `services/backend/src/`; `shared/` means `packages/shared/src/`; migrations are in
`services/backend/migrations/`.

**Principle.** Every transition that makes a live (ringing or accepted) call ineligible ends that call **in the same
database transaction** as the transition, through one helper built on `finishCall`. Removal from LiveKit then runs
from that transaction's own post-commit cleanup (path `finish`), exactly as hang-up and block do today. No RPC runs
inside the transition's transaction.

## 1. Paths

Today (`origin/main`): `finishCall` (`calls/routes.ts:87-93`) sets `state = 'ended'`, queues room cleanup
(`queueRoomCleanup`, `rooms/media.ts:234-238`, which defers `cleanRoom` to post-commit via `deliver.required`) and
delivers `call.ended` to both participants (`calls/routes.ts:91`). It is called on hang-up (`calls/routes.ts:317`),
deadline (`expireCall`, `calls/routes.ts:96-97`), live-call repair (`calls/routes.ts:258-259`) and block
(`safety/routes.ts:52-56`, for ringing and accepted calls).

| Transition | Trigger today | Owner of the trigger | Accepted call | Ringing call |
|---|---|---|---|---|
| Consent withdrawal | `PUT /v1/friendships/:id/call-consent` `enabled:false` deletes the row (`consent/routes.ts:91`); the call keeps running | T-025.2 | `finishCall(…, "hangup")` | withdrawer is caller: `cancelled`; callee: `declined` |
| Unfriend | no route | unfriend task (OQ-2); must call the §1.1 helper in its transaction | `finishCall(…, "hangup")` | as consent withdrawal |
| Suspension, ban | no route; operators and tests set `accounts.status` by SQL (`001_core.sql:9`; e.g. `backend.test.ts:1951`) | T-025.3 adds `setAccountStatus`; the moderation route (OQ-3) wraps it | `finishCall(…, "ended")` | `finishCall(…, "ended")`, as block does |
| Any change made by direct SQL (status, consent row, `friendships.removed_at`, a `blocks` row) | none | T-025.1 maintenance scan (§1.2) | `finishCall(…, "ended")` | `finishCall(…, "ended")` |
| Block | `POST /v1/blocks` | unchanged (`safety/routes.ts:30-65`) | `finishCall(…, "ended")` | same |
| Receive-calls off, quiet hours | `PUT /v1/me/call-settings` (`consent/routes.ts:115-124`); quiet hours also start by clock | T-025.2 (ringing only) | **not ended** (§1.3) | callee's own ringing calls: `declined` |

Other moderation inputs (an age-assurance failure, account deletion, a future `declared_adult` correction) are
account deactivations: they go through `setAccountStatus` or call the §1.1 helper in their own transaction. The scan
(§1.2) also catches `declared_adult = false` set by SQL. Warm-up is never revoked, so it is not a path.

### 1.1 The helper (`calls/`)

`endIneligibleCalls(db, deliver, services, scope, initiator)`, where `scope` is a pair `{a, b}` or one account, and
`initiator` is the participant whose own action caused the transition, or `null` (moderation, scan). The caller must
already hold the account lock(s) of the scope (§3). It:

1. `SELECT * FROM calls WHERE state IN ('ringing','accepted') AND <scope> FOR UPDATE` (at most one per pair,
   `active_call_pair`, `001_core.sql:78-79`; an account can have several, one per friend).
2. For each: `expireCall` with fresh `dbNow` (as block does, `safety/routes.ts:53`); skip if no longer live.
3. Re-evaluate eligibility **from the committed-in-this-transaction state** with the existing `relationship`
   (`calls/routes.ts:52-65`) and the friendship row; `warmedUp` is read from `friendships.warmed_up_at`; with
   `scope = account` the peer's account row is read without a lock (a concurrent peer transition is serialized on
   the call lock and is idempotent). If the call is
   still eligible (e.g. the scope's other friendship is unaffected), leave it. State-based, not change-based: a
   repeated or late call ends nothing twice and still ends a call whose earlier transition was missed.
4. Accepted: `finishCall(db, deliver, services, call, initiator ? "hangup" : "ended")`.
   Ringing with an initiator: the same update and events as the action route (`calls/routes.ts:318-333`):
   initiator is caller → `cancelled`, callee → `declined`, `queueRoomCleanup`, `call.<state>` to both.
   Ringing without an initiator: `finishCall(…, "ended")` (block's existing behaviour).
5. Return the ended call ids. No RPC, no `occupied()` probe (unlike `POST /v1/calls`, `calls/routes.ts:258`).

### 1.2 Backstop scan (`calls/`, maintenance)

`finishIneligibleCalls(services)` runs in the existing 1 s maintenance loop (`app.ts:106-116`) after
`expireRingingCalls`. One indexed query lists up to 25 live calls where either account is not `active` or not
`declared_adult`, the friendship is removed, a block exists either way, or mutual consent is missing (same predicate
as the VoIP recheck, `calls/routes.ts:208-221`). Each is handled in its own `change` transaction: `lockCall`
(`calls/routes.ts:41-50`) then §1.1 with `scope = {caller, callee}`, `initiator = null`. This bounds every
SQL-only transition to one tick (≤ 1 s) plus removal, by path `finish`. It acts on committed state only; it never
settles a provisioning or cleanup record (D-001).

### 1.3 Receive-calls and quiet hours

They are ring-time settings: `callRingEligibility` checks them (`calls/routes.ts:67-75`, `shared/calls.ts:253`),
`roomTokenEligibility` does not (`shared/calls.ts:275`), and `join-check.md` §2 step 4 applies them at ring time only.
So they **never end an accepted call**; the user hangs up. For a **ringing** call the server already refuses accept
(`calls/routes.ts:313-315`) and the VoIP push (`calls/routes.ts:227-230`). T-025.2 adds: after `PUT
/v1/me/call-settings` commits, each ringing call with `callee = me` gets its own `change` transaction (`lockCall`,
re-check `ringEligibility`) and is `declined` if ineligible (the callee's own action, so honest and silent). Quiet
hours that begin by clock during a ring need no new path: accept is refused and the ring expires at `ringExpiresAt`
as today. This is UX, not a safety property; safety rests on the accept and mint checks.

## 2. Ordering and races

Order inside one transition: (1) account lock(s); (2) the transition write (consent delete, friendship
`removed_at`, status); (3) §1.1: call row lock, `state` change, `room_cleanup` insert; (4) commit; (5) post-commit:
`call.*` events and the first `cleanRoom` (`deliver.required`, `rooms/media.ts:236`), which removes every mapped
identity, deletes the room and confirms absence (`rooms/media.ts:208-232`); (6) on failure, `retryRoomCleanup`
backoff and alert (`rooms/media.ts:185-195`, `240-245`). Steps 2 and 3 commit together, so no reader ever sees an
ineligible relationship with a live call (except an SQL edit, until the §1.2 tick).

Races (T-019 references are to `join-check.md`):
- **Join check (§2) before the transition commits.** The join check holds `lockCall` (accounts then call); the
  transition waits on the account lock. If the join check allowed, the participant is in the room when step 5 runs;
  `cleanRoom` removes it (path `finish`). If the transition's commit comes first, the join check sees `ended` and
  denies (path `join`); both removals complete on absence (§4.2 step 1). Neither path waits for the other.
- **Join event after the commit.** Denied: call ended; queues cleanup due now on the same row (§4.3,
  `ON CONFLICT`). Duplicate removal items are harmless (§4.2).
- **Sweep pass (§4.5).** A synthetic join for a participant of an ending call waits on `lockCall`, then denies; same
  as above. A sweep that lists the room after step 5 deleted it sees absence. The sweep never ends the call itself.
- **`room_started` or late CreateRoom forward.** Call not accepted → cleanup due now on the existing row (§4.3).
  A pending `room_provisioning` row makes `finishCall` report `cleanupPending`; `cleanRoom` keeps the record until
  proof of arrival or release (T-016, D-001).
- **Stale-room repair in progress (§3).** The call's `room_cleanup` row may already exist with a `stale_sid`. End
  supersedes repair: `queueRoomCleanup` for a call that is no longer accepted must clear `stale_sid` and make the row
  due now, so `cleanRoom` closes whatever generation of R is present instead of dropping the row on a SID mismatch
  (§3 step 2). Requirement on T-019.1e (or T-025.4 if 1e has merged).
- **Token mint racing.** The mint holds `lockCall`; the transition waits. A token minted just before the commit is
  covered by the join check and the `finish` removal (D-004: expiry is not relied on).
- **Two transitions at once** (withdraw + hang-up, withdraw + block, suspend + unfriend): serialized by the account
  locks; the second finds the call not live and ends nothing (§3).

## 3. Idempotency and lock order

Global order, unchanged from T-016/T-019: **account rows (`lockAccounts`, ascending `id COLLATE "C"`, `db.ts:56-61`)
→ friendship, consent and block rows → call row → `room_cleanup` / `room_provisioning` rows**. Existing holders:
`lockCall` (accounts then call, `calls/routes.ts:46-47`); block (accounts, friendship update, consent delete, calls
`FOR UPDATE`, `safety/routes.ts:35-50`); consent PUT (`lockActiveFriendship` → `lockAccounts`, `friends.ts:59-73`).
New holders:
- Consent withdrawal and unfriend: already hold both accounts (`lockActiveFriendship`); §1.1 adds the call lock.
- `setAccountStatus`: locks **only the target account**, updates status, then §1.1 with `scope = account`, locking
  each live call without the peer's account lock. Deadlock-free: any other holder of that call lock holds the
  target's account lock first (excluded) or is `cleanRoom`, which never requests an account lock. Peers' calls cannot
  appear meanwhile: creating or accepting a call needs the target's lock (`calls/routes.ts:245`, `299`).
- The scan takes `lockCall` per call (pair order).
- `cleanRoom` (call then cleanup lock, no accounts, `rooms/media.ts:197-200`) is unchanged.

**Lock budget** (`join-check.md` §2 step 3, §8). Transitions add no RPC under any lock, so a join check waits for a
transition only for its DB work. The one long holder stays `cleanRoom` during a live-call stale repair (several 2 s
RPCs, `rooms/media.ts:16`): a transition (and block, already today) can wait on that call lock while holding account
locks, so a concurrent join check on the pair may exhaust its 5 s budget and fail closed. That is safe (the join is
denied anyway while a repair row exists, §2 step 4b) and is risk-listed (§9), not changed.

**Idempotency.** End is decided from current state under the call lock (§1.1 step 3), so repeated, concurrent or
backstop transitions end a call once: one `state` change, one `room_cleanup` row (`ON CONFLICT`), one `call.ended`
(or `call.declined`/`cancelled`) emission per transition that actually changed the state. A retried HTTP request
finds the call not live and returns its normal response.

## 4. What the other party's app sees

Goal: the friend learns nothing from the end event that a normal hang-up, cancel, decline, block or duration end
would not tell them. Revocation stays push-silent (PROJECT.md; `shared/signaling.ts:17-22`; `consent/routes.ts:94`).

| Transition | Accepted: both sessions get | Ringing: both sessions get | Response to the initiator |
|---|---|---|---|
| Consent withdrawal by X | `call.ended`, reason `hangup` (as if X hung up) | X caller: `call.cancelled`; X callee: `call.declined` | the normal consent state (200); no 503 |
| Unfriend by X | same as consent withdrawal | same | the unfriend route's normal response |
| Suspension or ban of X | `call.ended`, reason `ended` (as block and duration end) | `call.ended`, `ended` (as block) | n/a (function or moderation route) |
| SQL edit (scan) | `call.ended`, `ended` | `call.ended`, `ended` | n/a |

- No `consent.updated` reaches the friend; the friendship is not touched by a withdrawal. A suspended or banned
  account's sockets are already closed by the deactivation trigger (`005_session_revocation.sql:22-23`,
  `auth/revocations.ts:41`), and it drops out of the friend's list (`friends.ts:200`), exactly as today; `ended` does
  not tell block, suspension, ban or account deletion apart.
- Timing: events are emitted after commit, within the transition's request (best-effort hints; clients resync over
  REST, M1 delivery model). `GET /v1/calls/:id` shows `ended`/`declined`/`cancelled` from the commit on.
- **Token reason order (leak fix, T-025.4).** For a call that is no longer accepted, `POST /v1/calls/:id/token` must
  answer `403 not_accepted` before any relationship reason; today `relationshipIneligibility` runs first
  (`shared/calls.ts:235-244`, `rooms/routes.ts:33-38`), so a friend's reconnect after a withdrawal would get
  `no_mutual_consent`. The fix is in the route (check `fresh.state` first), no contract change.
- **Clients** (T-015, calls UI): on any `call.ended`/`declined`/`cancelled` for the current call, stop the microphone
  and leave at once (D-004). When the user withdraws consent or unfriends during a call, the app ends its own media
  first. Neither app shows a reason beyond "Call ended".
- **Contract:** no `@yaarian/shared` schema change is needed: `CallEndReason` already has `hangup` and `ended`
  (`shared/calls.ts:28-30`). Recommended comment-only change for the orchestrator: extend the `CallEndReason` doc
  comment and the `signaling.ts` delivery rules to say "`hangup` is also sent when a participant withdraws consent or
  unfriends during the call; `ended` also covers moderation". OQ-1 asks to confirm the mapping.

## 5. LiveKit unreachable (D-004, D-001)

The transition never calls LiveKit before commit, so an outage cannot delay or roll back it: the call is `ended` (or
`declined`/`cancelled`) and the `room_cleanup` row exists in the same commit. Post-commit `cleanRoom` fails, the row
backs off (cap 30 s) and raises the fixed-code `room_cleanup_stuck` alert at the configured attempts or age
(`rooms/media.ts:185-195`); the row survives restarts and is retried until confirmed absence with no pending
provisioning. Token mint is refused at once (state check). A join is denied when the join check runs, but its
removal (fail-closed path, `join-check.md` §1) cannot complete while admin RPCs fail. No timer, token expiry or alert clears anything; the HTTP response does not become 503 (the safety state is
committed, and media enforcement does not depend on the client's response).
Accepted gap (D-004): until LiveKit is reachable, already-connected audio of a non-cooperating client continues.
Cooperating clients close it: the initiator's app (consent, unfriend) leaves at once, and the friend's app leaves on
`call.ended`, so in the moderation case the friend stops hearing the suspended account even during the outage.

## 6. Acceptance tests

Bounds: "at once" means the call's end is in the **same commit** as the transition (bound 0), the end event reaches
both connected test sessions ≤ 1 s after the response, a token request after the response is refused, and a
connected participant is removed by path `finish` ≤ 5 s after the commit (local threshold, as T-019 §6) with the
sweep, the cleanup retry loop and `room_started` held, so no other path can remove it.

**Tier A: backend suite (`test:m1`, real Postgres and Redis, the suite's recording fake `Media`; maintenance off
unless stated).** The fake records each `close()` with the caller tag; the first post-commit attempt is tagged `finish`.
- A1 Consent withdrawal, accepted call: in the PUT's transaction the call is `ended`; both get `call.ended`
  `hangup`; the friend gets no `consent.updated`; one `room_cleanup` row; `close()` tagged `finish` before any retry;
  either side's token → `403 not_accepted`; response is the normal 200 state.
- A2 Withdrawal while ringing: by callee → `declined`, by caller → `cancelled`; event payloads equal to the action
  route's (same strict schema, same keys); no extra push.
- A3 `setAccountStatus(B, suspended)` and separately `banned`, with B in an accepted call with A and ringing from C:
  both calls end in the same commit with `ended`; B's sockets close; A's and C's tokens refused.
- A4 Scan: for each SQL edit (status, consent row delete, `removed_at`, `blocks` insert, `declared_adult = false`)
  one maintenance pass ends the call with `ended`, path `finish`; an eligible call in the same pass is untouched.
- A5 Receive-calls off and quiet hours set while ringing → `declined`; while accepted → call stays, token mints.
- A6 Idempotency and races, each with a test hook that pauses the first transaction after its locks: withdraw ×2,
  withdraw + hang-up, withdraw + block, suspend + withdraw, scan + withdraw. Exactly one state change, one cleanup row,
  one end event per session; the second request returns its normal response.
- A7 Lock order: 50 rounds of concurrent {withdraw, block, suspend, hang-up, token mint, scan} on one pair and one
  third account; no `40P01` deadlock, every round ends the call once.
- A8 Outage: fake `close()` throws; the transition still returns its normal response; the call is ended; the row
  stays across an app restart on the same DB, `attempts` grows, `room_cleanup_stuck` fires at a low test threshold,
  nothing is deleted with time; restore → row completes on the next retry.
- A9 Token order: after each path, the friend's token request returns `not_accepted`, never `no_mutual_consent`,
  `not_friends` or `suspended`.

**Tier B: real LiveKit (T-019.2 harness, its own Compose project, admission evidence and removal-path recorder).**
Harness clients never act on events (non-cooperating), so only the server can remove them. Hold sweep, cleanup retry
and `room_started`. At least three trials per timed path; record deltas only.
- B1 Consent withdrawal during two-way tone flow: last non-silent frame each direction ≤ t0 + 5 s, removal path
  `finish`, room absence confirmed (T-019 T3 method).
- B2 Suspension of B via `setAccountStatus` during tone flow: same bounds, path `finish`.
- B3 Scan: SQL status update during tone flow: same, ≤ one tick + 5 s, path `finish`.
- B4 Join race: (a) B's `participant_joined` held at the receiver until the transition commits, then released →
  denied, its removal item completes on absence; (b) a join check holding `lockCall` with the probe delayed 1.9 s
  while A withdraws → the transition completes, B removed by `finish`.
- B5 Sweep race: a pass running across the commit (sweep released for this case) → one cleanup row, any extra
  removal items complete, no error.
- B6 Stale repair: a repair row with `stale_sid` exists when A withdraws → row made due now, `stale_sid` cleared, the
  present room (any SID) deleted, absence confirmed.
- B7 Outage (T-019 T4 method: admin RPCs cut): withdraw during tone flow; DB state committed, presence continues
  (the D-004 gap, reported, not failed), `room_cleanup_stuck` raised; restore → removal (path `cleanup`) within one
  scheduled retry + 5 s, reported separately.
Not tested here: the unfriend route (its task reuses A1, A2, A6 and B1 verbatim) and the moderation route (wraps A3).

## 7. Phase 2 slices

Each PR ≤ about 400 changed lines including tests, one critical area, typecheck, lint, `test:m1`, repo gate and
required CI, fresh Astra and Opus reviews (CRITICAL). No new dependencies, no `packages/shared` edit (OQ-1's comment
change, if wanted, is the orchestrator's own PR). Start after T-023 merges (spec).

| PR | Area | Content | Depends on | Est. lines |
|---|---|---|---|---|
| T-025.1 | calls | §1.1 helper, §1.2 scan wired into `app.ts`; tests A4, A7 (scan rounds), A8 | `main` | 300–350 |
| T-025.2 | consent | withdrawal calls the helper; §1.3 ringing decline on settings change; A1, A2, A5, A6 | 25.1 | 250–300 |
| T-025.3 | safety | `setAccountStatus` (target lock, status, helper) in `safety/moderation.ts`, README operator line; A3, A7 | 25.1 | 150–200 |
| T-025.4 | rooms | token route checks call state first (§4); `queueRoomCleanup` clears `stale_sid` if not folded into T-019.1e; A9 | 25.1, T-019.1e | 100–150 |
| T-025.5 | tests | Tier B: B1–B7 and the `finish` recorder tag | 25.2, 25.3, T-019.1d, 1e, 1f, 2a | 300–400 |

25.1–25.3 need no T-019 slice (they use `finishCall` and T-016 cleanup as on `main`). If T-014 changes the
call-settings write first, 25.2 rebases on it.

## 8. Open questions (for the orchestrator; OQ-1 to OQ-3 may need the human)

- **OQ-1 End reason for participant-initiated transitions.** Recommended: consent withdrawal and unfriend end an
  accepted call as `hangup` and a ringing call as `cancelled`/`declined` by role (indistinguishable from the
  participant's own action); moderation and scan use `ended` (as block). Alternative: `ended` everywhere (simpler,
  but a mid-call `ended` before the duration limit tells the friend "block, moderation or withdrawal").
- **OQ-2 Unfriend.** No route exists. Is unfriend in scope before beta, which task adds it, and what does the
  ex-friend see (recommended: as block for the friendship, no event; calls per §4)? It must call §1.1 in its
  transaction; T-025 does not add the route.
- **OQ-3 Moderation tooling.** T-025.3 adds `setAccountStatus` and documents it for operators; the moderation route
  and review workflow stay in the pre-beta moderation backlog (`tasks/M1-plan.md:117`), which needs a task id.
- **OQ-4** Optional comment-only `@yaarian/shared` change (§4 "Contract"): the orchestrator's call.

## 9. Risks

- **SQL edits** end calls within one maintenance tick (≤ 1 s), not in the same commit; the sweep stays the last
  backstop if maintenance is down.
- **Lock waits behind `cleanRoom`** during a live stale repair (§3): pre-existing for block; join checks may fail
  closed (safe). If T-019 measurements show budget exhaustion in practice, move the transition's call lock to
  `NOWAIT` plus retry.
- **D-004 outage gap** unchanged (§5); revisit before beta with T-019's measured numbers.
- **Stale-SID rule** (§2) is a cross-task requirement on T-019.1e; if missed, an ended call during repair keeps its
  row until the sweep re-evaluates the room (§3 step 2), alerting meanwhile, never settling on a timer.
