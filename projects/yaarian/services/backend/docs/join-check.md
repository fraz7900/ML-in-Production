# T-019 Phase 1 · Checking LiveKit joins

Design only (D-009, 2026-12-18). Fix pass 1 (D-015: moved from the Astra designer to the Opus design consultant).
D-004 and PROJECT.md govern media termination (TB2–TB5). D-001 governs records: nothing is settled on a timer.
Written against the T-016 fix head `origin/agent/T-016-yaarian-delivery-2` (0be9a1b); implement against the merged fix.
The index of round-1 findings is in §9.

This is a **post-join** check: some media can flow before removal. On self-hosted LiveKit, expiry gates first
admission only (v1.14.1 admitted a join about 59 s past signed expiry), connected clients receive refreshed
credentials, and removal does not revoke them. Keep issuance at 1–60 s. During webhook or control-plane outages
there is **no hard bound** on joins, rejoins or continuing audio. The ending or blocking app always stops its own mic
and leaves at once.

## 1. Internal webhook intake (`rooms/webhook.ts`)

- Dedicated Fastify listener, `POST /internal/livekit`, reachable only from the LiveKit service (private ingress, TLS
  outside dev/test). Not in public routing, session middleware or `@yaarian/shared`. Each backend environment
  (staging, production) has its own dedicated LiveKit deployment and database; no LiveKit serves two environments.
- **Startup rule (F-T-019-201, F-T-019-6).** Config validation refuses to start any deployment environment other
  than `development` and `test` unless `LIVEKIT_WEBHOOK_ENABLED=true`, `LIVEKIT_SWEEP_ENABLED=true` (§4.5) and
  `LIVEKIT_ROOM_SCOPE=exclusive` (§5). An absent value counts as disabled. The call and token routes are registered
  only after the webhook listener is bound and the sweep is scheduled; a bind failure aborts startup. In development
  and test both flags default off; there they are enabled only after the §2–§4 enforcement and §5 scoping tests pass.
  Test (T-019.1g): for `staging` and `production`, each flag absent, `false` or `true` in every combination; only
  both `true` with `exclusive` starts. The default production config (no flags) fails to start, and an occupied
  listener port aborts startup. Until T-019.1g lands, no T-019 code is deployed outside development and test.
  **D-188 (M1, supersedes the rule above where they differ):** the sweep stays off outside development and test, and
  config validation refuses `LIVEKIT_SWEEP_ENABLED=true` in staging and production (`livekit_sweep_forbidden`). Staging
  and production start only with `LIVEKIT_WEBHOOK_ENABLED=true`, `LIVEKIT_ROOM_SCOPE=exclusive`, a fixed nonzero
  `LIVEKIT_WEBHOOK_PORT` and the sweep off; there is no "sweep is scheduled" condition. The sweep gates (§4.5) are a
  post-M1 task. The listener binds `127.0.0.1` inside a plugin of `buildApp` that registers the call and token routes
  after the bind (T-019.1g-i). The migrations and the consent era barrier run once and commit before the webhook binds, so
  no join is ever checked against restored consents (D-197). The webhook port is reserved only while the webhook is enabled.
  For M1 `LIVEKIT_ROOM_SCOPE=exclusive` is a deployment assertion (one dedicated LiveKit per environment, §5) and no
  code reads it: rooms that are not calls are ignored with a count, exactly as in `own_calls`, and orphan cleanup (§4.4) is
  post-M1.
- Accept only `application/webhook+json`, UTF-8, no content encoding. Cap 64 KiB including chunked bodies (413;
  unsupported format 415). Scoped buffer parser; reject invalid UTF-8; the string must round-trip byte for byte. No
  prior JSON parsing, trimming or reserialization.
- Require exactly one nonempty Authorization header and pass the exact token to
  `new WebhookReceiver(LIVEKIT_API_KEY, LIVEKIT_API_SECRET).receive(raw, auth, false, 5)`. In
  `livekit-server-sdk` 2.20.2 this verifies the JWT signature, issuer and required expiry (5 s tolerance), compares
  the signed SHA-256 to the body, then decodes. Never `skipAuth`. Failure: 401, no effects. Verify the header name
  and MIME on v1.14.1 in T-019.1g (the SDK exports an unused `Authorize` spelling).
- Project only needed fields. Require a nonempty event id (≤128 bytes), event type and `createdAt` (int64 s). For
  `participant_joined` require room name, room SID, participant identity and participant SID; for `room_started`
  room name and SID. Malformed or missing targets: 400 and a fixed-code count; the inventory sweep (§4.5) is the
  backstop. Other verified types: 204.
- **Stale verified events are processed, not dropped** (F-T-019-104). The signed JWT expiry already bounds replay of
  the signature. A `createdAt` outside [now − 300 s, now + 5 s] only raises the fixed-code `livekit_event_stale`
  count. The decision is always a fresh check at processing time and every removal is bound to the event's room and
  participant SIDs (§4.2), so an old event can remove only a participant that is still in that exact generation and
  still fails the check.
- Postgres inbox keyed by event id: insert on conflict do nothing, process under a row lock, commit the decision
  with its work items. Store only opaque targets (room name, room SID, identity, participant SID), work kind and retry
  state. Drop targets at completion. 204 only after that commit. Duplicates resume pending work or acknowledge
  completed work. Distinct ids get separate checks. Completed ids are kept 1 h (a replay after that is harmless, as
  above); pending work never ages out.
- Bound DB acquisition and statements. On **any** check error (DB unavailable, uncertain commit, lock budget
  exhausted, probe failure) immediately run the LiveKit-only removal procedure of §4.2 for the verified targets in
  memory, persist the item if possible, return 503 and alert. A DB error never implies termination. Webhook
  redelivery is not relied on.
- Empty responses, fixed error codes, aggregate counts only. No request or exception dumps anywhere (proxy, test,
  SDK). Never log IP, URL/query, headers, tokens including `access_token`, body, metadata, identities, names, SIDs,
  event ids, relationship state or raw provider errors.

## 2. Decision for `participant_joined`

Event E names room R (the exact `CallId`), room SID Rs, identity I, participant SID Ps.

1. **Scope** (§5): if R is not a call in this database, `own_calls` mode ignores E (204, count); `exclusive` mode
   treats R as an orphan room (§4.4) and removes the participant.
   (Note 2026-12-27 in §5: an erased call's id is in scope.)
2. **Probe before locks**: read the call's retained generation (`room_nonce`, `room_sid`, pending rows) without a
   lock, then `rooms([R])` (§4.1) returns the current room's SID and metadata, absence, or an error. An error is a
   check error (§1). Under the lock (step 3), if the retained generation differs from that snapshot, the probe is
   outdated: retry from step 2 within the lock budget; no RPC runs under the lock (F-T-019-108).
3. **Lock** in `lockCall`'s order: the pair keys shared (A S, P S), then the call row `FOR UPDATE`, and no account row
   lock (T-029 S5d-1). The check takes these first, each wait bounded by what is left of the budget, and `lockCall`
   then re-enters them. Then `expireCall` with fresh DB time, final `dbNow < callDeadline`. Expire and queue cleanup
   if the deadline passed. Lock wait budget (F-T-019-107): `JOIN_CHECK_LOCK_WAIT_MS`, default
   `2 × RPC_TIMEOUT_MS + 1000` (5 s). Outside cleanup, the one call-lock holder that makes an RPC is `prepareRoom`,
   which holds the lock across one 2 s probe while a provisioning record is pending; the token route probes before it
   takes its locks (T-029 S4). `cleanRoom` holds the call row across its RPCs for longer, but only for calls with a
   cleanup row, whose joins are denied anyway. A lock timeout retries the check within the budget; only an exhausted
   budget is a check error.
4. **Allow** only if all hold: (a) `call_participants` maps (R, I) to the caller or callee (opaque cp identity from
   `rooms/routes.ts`; never handle, SID or metadata); (b) the call has a **current generation** (§3): accepted, room
   ready, no `room_provisioning` row, no `room_cleanup` row, and the probed room's SID and metadata equal the call's
   retained `room_sid` and `room_nonce`; (c) **Rs equals that SID**; (d) as for minting, `warmUp` and
   `relationship` on that friendship, then `roomTokenEligibility({ ...facts, requesterIsParticipant: true,
   callState: fresh.state }).eligible` (both active, both declared adult, friends, warmed up, mutual consent, neither
   direction blocked). Quiet hours and the receive-calls switch apply at ring time only.
5. **Otherwise deny** and commit a removal item (Rs, I, Ps) (§4.2). Additionally, in the same transaction: an ended,
   expired, declined or blocked call queues room cleanup **due now** (§4.3); a live accepted call whose present room
   mismatches the retained generation with nothing pending starts the stale-room repair (§3), bound to the probed
   stale room SID; a join whose Rs is an old generation while the current room matches affects only Rs (§4.2), never
   the current room or participant (F-T-019-108). A bad participant alone never destroys a legitimate call.
   Serialize with block and end so a later transition still commits its own cleanup. No reason is exposed to peers.

The SDK event union has `participant_joined`, `participant_left` and `participant_connection_aborted` and no
reconnect event. **Hypotheses for §6**: a full rejoin emits another `participant_joined`; a signal resume or ICE
restart may emit none. Every delivered join is checked; block and end never wait for one.

## 3. Room generation and live-call repair (F-T-019-101, F-T-019-108)

- **Generation.** New columns `calls.room_nonce`, `calls.room_sid` and `room_cleanup.stale_sid`. The `CreateRoom`
  reply and the probe return the SID and `reserveProvisioning` clears both call columns with `room_ready_at` (rooms,
  T-019.1a). `settleRoomProvisioning` stores the settled nonce and an optional SID (calls, T-019.1b); a caller that
  passes no SID leaves `room_sid` null, which reads as stale and is repaired. Never adopted from an event.
- **Room absent while the call is live** (LiveKit closed it after `emptyTimeout: 60`): `room.auto_create=false` stays
  (§5), so a rejoin is refused rather than auto-creating an impostor room. The client then asks the token route,
  which already repairs an absent room (reserve `repair`, CreateRoom, new generation). Nothing is denied for lack of
  a room.
- **Stale room while the call is live**: a room named R is present but its metadata or SID differs from the retained
  generation, with no provisioning pending. Sources: a late duplicate CreateRoom forward recreating R after an empty
  close, or a legacy call settled before the generation columns. Repair, in order:
  1. Insert (or make due now) the call's `room_cleanup` row, recording the stale room SID observed by a probe that
     is current for the retained generation (§2 step 2). Its presence **fences provisioning**: the token route and
     `prepareRoom` return 503 retryable and never reserve while it exists, so a repair CreateRoom cannot race the
     DeleteRoom by name.
  2. `cleanRoom` (call and cleanup locks held) probes R. Only if the probed SID equals the recorded stale SID does it
     close the room as for an ended call (remove mapped identities, DeleteRoom, probe absence); an absent R goes
     straight to step 3. If R now has another SID, it deletes nothing, drops the row and re-evaluates that room as a
     fresh `room_started`. Removal and deletion are thus bound to a room generation (room SID, and participant SID in
     §4.2), never to the name alone.
  3. When absence is confirmed and the call is still accepted, the same transaction deletes the row, clears
     `room_ready_at`, `room_nonce`, `room_sid` and sets `room_retry_at` to now. The next token request (or
     `prepareRoom`) reserves a `repair` and creates a fresh generation.
  Triggers: the token route's probe (it now compares SID and metadata, not only presence), a `room_started` for R, a
  denied join into R, and the inventory sweep. Every path ends in a matching generation or an ended call; a live call
  cannot lock itself out. Legacy calls need no drain: they take this path on first use.
- **Limit of the fence (D-160, F-T-019-1921, 1942).** LiveKit's DeleteRoom names a room, not a generation, so the fence
  cannot fully order a name-addressed delete against a repair CreateRoom. A delete that was delayed or whose outcome was
  uncertain (a timeout, an intermediary) may be applied after absence was confirmed and a fresh generation was minted, and
  then removes the fresh room. This is an accepted availability-only residual: the participants drop, a rejoin is refused
  (`auto_create=false`), and the next token request for the still-live call finds the room absent and rebuilds it (§3,
  "Room absent while the call is live"). Eligibility, consent and privacy rules are unchanged. Revisit with the T-019
  phase 2 numbers (§8).
- **Ringing call with a room** (no backend path creates one; an operator or foreign creator could): queue cleanup;
  accept is fenced by the row (503 retryable) until absence is confirmed.

## 4. Removal, deletion and reconciliation

### 4.1 Transport (F-T-019-109)
All room-service calls extend T-016's `rpc()` in `rooms/media.ts` (`redirect: "manual"`, 2 s timeout, first-hop
classification). New `Media` methods: `rooms(names)` → `{ name, sid, metadata }[]` (ListRooms); `participants(room)`
→ `{ identity, sid }[]` (ListParticipants); `remove(room, identity)` (RemoveParticipant). `RoomServiceClient`
remains a signer only; none of its RPC methods are used. The fail-closed path (§1) uses the same transport with no DB
dependency. Destructive RPCs never run inside account transactions, except T-016's existing `cleanRoom`.

### 4.2 Removing a denied participant (F-T-019-108, F-T-019-4)
A removal item (Rs, I, Ps) runs immediately after commit, then on the cleanup backoff:
1. `rooms([R])`: room absent, or its SID ≠ Rs → **complete** (generation Rs is gone, so Ps is gone).
2. `participants(R)`: no entry with identity I, or its SID ≠ Ps → **complete**. If I is present with another SID
   (a replacement), commit a fresh check for that participant (same §2 decision, keyed by its SID).
3. Otherwise `remove(R, I)`, ignore the response (success, 404 and a lost reply are all inconclusive), and repeat
   from 1.
Only a successful list completes an item; a failed or ambiguous list never does. Participant SIDs are unique across
rooms, so a room replaced between steps 1 and 2 fails the SID test and the item completes without touching the new
participant. Residual race: RemoveParticipant addresses by identity, so a replacement that joins between step 2 and
step 3 can be removed. That is an availability cost only: the replacement rejoins and is checked afresh.

### 4.3 Ended, blocked and late rooms (F-T-019-3, F-T-016-104)
- The end and block paths keep T-016's `finishCall` → `queueRoomCleanup` without webhooks.
- **New evidence makes cleanup due now.** `queueRoomCleanup` becomes insert, or update `retry_at = clock_timestamp()`
  under the row lock, keeping `attempts`, `created_at` and `alerted`. Evidence: a verified `room_started` or denied
  join for a non-accepted call, a stale-room repair, an inventory sighting.
- `room_started` for R: not accepted → cleanup due now; accepted with provisioning pending → leave the room and set
  `room_retry_at` to now so `prepareRoom` settles it promptly; accepted with a current, matching generation → leave;
  accepted, nothing pending, mismatch → stale-room repair (§3); ringing → §3. "Mismatch" is decided on a fresh probe
  taken as in §2 step 2, never on the event's SID alone, and the repair is bound to the probed SID.
- **F-T-016-104** (a single late CreateRoom forward while fenced re-admits a blocked user's still-valid token until
  the next cleanup pass, up to the 30 s backoff cap): closed on two independent paths while webhooks flow: the late
  `room_started` makes cleanup due now, and the blocked user's `participant_joined` is denied and removed (§2). §6
  T2b and T5 measure each path with the other held. Without webhooks the window is the inventory cycle (§4.5);
  without the control plane it is unbounded (D-004).
- Everything else follows T-016: `room_cleanup(call_id)`, `retryRoomCleanup`, proof of arrival committed before any
  destructive request, completion only with confirmed absence **and** no possible outstanding backend create. A 404
  alone, timeout, redirect, mismatched nonce or empty probe with a create in flight settles nothing.

### 4.4 Orphan rooms (`exclusive` scope only)
A room whose name is no call in this database cannot satisfy migration 004's foreign key. A pending inbox row is its
cleanup record, with the same close, probe, backoff and alert rules. Recheck under lock that no call appeared before
delete; never fabricate a call. In `own_calls` scope orphans are ignored (§5).
(Note 2026-12-27 in §5: the room of an erased call is not an orphan.)

### 4.5 Retry, alert and inventory sweep (F-T-019-105, F-T-019-103)
- Retry uncertain work with T-016's increasing delay capped at 30 s. Raise fixed `room_cleanup_stuck` at the
  configured attempts or age (defaults 5 or 60 s), preserved across restart. Delays only schedule; no timer, token
  expiry or alert clears a record.
- **D-188 (M1):** the sweep stays off outside development and test and config validation refuses it in staging and
  production (§1). The sweep-gates design below is post-M1. The rest of this section describes the sweep where it is enabled.
- When `LIVEKIT_SWEEP_ENABLED` (development and test only for M1, §1), sweep at startup and every
  `LIVEKIT_INVENTORY_INTERVAL_SECONDS` (default 15; tests use 2). One pass: one
  `rooms([])` listing, then at most `LIVEKIT_INVENTORY_ROOMS_PER_PASS` (default 50) in-scope rooms in name order from
  a persisted cursor. Each room goes through the `room_started` rules; each listed participant goes through the §2
  decision as a synthetic join keyed by (room SID, participant SID), so repeated passes add no duplicate items. A
  full cycle is ⌈in-scope rooms / 50⌉ passes. A failed listing is unknown, never absence.
- Bound: a connected participant whose join event was lost, stale, malformed or oversized, or who became ineligible
  without an end or block (suspension or ban, consent withdrawn, unfriended), is removed within one full cycle plus
  removal time. At M1 scale (single instance, under 50 live rooms) that is one interval: ≤ 15 s + removal.
- **Gate for T-019.1g (D-169; F-T-019-2024, 2025).** Slice 1f does not meet that cycle bound or the one-interval removal
  bound in two cases: under room turnover between pages (a room that stays present can be missed for two passes) and
  under slow per-room probes (the serial `room_started` decisions plus four participant workers decide the last of 17-49
  rooms after about 20 s at 1.3-1.75 s per RPC). 1g must close both, with the T-019 phase-2 LiveKit numbers, before
  `LIVEKIT_SWEEP_ENABLED` can be on outside development and test. Until then the bound above is a design target only.

### 4.6 Operator runbook (backend README)
List pending cleanup, provisioning and inbox rows in a restricted DB session (`room_reconciliation` view plus inbox
counts); inspect attempts and latest probe; restore callback, key, DB and admin connectivity; re-drive the sweep.
Ambiguous or legacy creates follow T-016's procedure: isolate and drain senders, obtain positive proof that no
forward remains, release, delete, confirm absence; without proof retain and escalate. Close only with no pending rows
for resolved targets and a clean sweep.

## 5. Scoping and local Compose (F-T-019-106, F-T-019-2)

**Note 2026-12-27 (T-052).** "A call in this database" now includes an erased call, whose id `call_refs` keeps and never
gives again. In both scopes its room must go: a join is refused, the participant removed and a `room_started` check
stored; `room_started` and the sweep, where it runs, close the room by its name, and the inbox row stays pending until a
probe finds no such room.

- **Scope rule in the backend.** `LIVEKIT_ROOM_SCOPE` is `own_calls` or `exclusive`. Config validation requires
  `exclusive` in staging and production, where each environment has a dedicated LiveKit (§1); dev and test default
  to `own_calls`. In `own_calls` the backend acts only on rooms whose name is a call id in its own database: other
  rooms are ignored by the webhook (204, count) and skipped by the sweep, and orphan cleanup is off. Call ids are
  random opaque ids, so two databases never share one. No backend can remove another suite's participants or delete
  its rooms, with one exception: the fail-closed path (§1, §10 R6) has no database to check scope, so in
  `own_calls` it can remove a participant from a room that is not one of its calls. That is why each test project has
  its own LiveKit (next point). In `exclusive` scope every room belongs to the backend (F-T-019-1324).
- **One LiveKit per test project.** The shared default stack keeps **no** webhook. T-019's tests run in their own
  Compose project (T-021, PR #28: env-driven host ports, LiveKit behind the `media` profile) with an override file,
  `infra/docker-compose.webhook.yml`, applied only by that project and by the CI job that runs these tests. Never
  restart or reconfigure the shared stack (operator only, via the orchestrator).
- **One merged LiveKit config.** The override replaces `LIVEKIT_CONFIG` with a single JSON document that keeps the
  existing admission rule (no `--config-body`, no second source): `room.auto_create` stays `false`, and
  `webhook.urls` is `["http://127.0.0.1:${YAARIAN_WEBHOOK_PORT}/internal/livekit"]` with `webhook` signed by the
  existing development-only key name from `--keys`. The receiver uses the same dev key pair. Dev credentials never
  leave dev/test.
- **Reachability.** v1.14.1 runs bridged with `--bind 0.0.0.0` and loopback-published ports, and its 127.0.0.1 is
  container-local. Proposal for Linux dev/CI: in the override only, host networking for that project's LiveKit,
  `--bind 127.0.0.1`, ports and RTC range from the project's T-021 variables in the same JSON, backend listener on
  127.0.0.1 at `YAARIAN_WEBHOOK_PORT`; Postgres and Redis unchanged; signaling stays `ws://127.0.0.1`. Assumptions,
  checked in T-019.1g before enabling: every TCP and UDP socket binds loopback (socket inspection plus a non-loopback
  negative check); a join to an absent room is still refused; a real signed event arrives; two-way media works. If
  host mode cannot keep RTC on loopback, keep bridging and run the receiver in LiveKit's network namespace with a
  private connection to the backend. No public callback port.

## 6. Measurement and acceptance (T-019.2, no results yet)

Tests first, locked `@livekit/rtc-node` 1.2.4, synthetic accounts A and B, a fresh accepted call per trial, dedicated
DB, Redis prefix and the project's own LiveKit (§5). One harness monotonic clock; wall time only for JWT validity.
Record deltas and counts only; no audio is recorded.

**Admission evidence** (F-T-019-5). rtc-node 1.2.4 never emits `RoomEvent.Connected` (commented out in
`src/room.ts`). Record `t_start` before `connect()`; admission time is the earliest of: `connect()` resolving or
`ConnectionStateChanged` to Connected, the test hook's receipt of a verified `participant_joined` for that SID, and
the first sighting of that SID in a 100 ms `participants(R)` poll on the harness's own transport. Admission needs at
least one of the last two (independent of the client), so a removal that beats `connect()` still counts. If only
`t_start` can serve as origin it is used as a conservative origin. No independent evidence means **refused**: it is
reported, never timed.

**Attribution.** Test-only controls (rejected by config validation outside `test`) can hold, per call, the
`room_started` handler, the cleanup retry loop and the sweep, and can drop webhooks at the receiver. Every removal
RPC is tagged in an in-memory recorder with its path (`join`, `room_started`, `cleanup`, `sweep`, `fail_closed`).

**Late room staging.** With `auto_create=false` a join into an absent room is refused, so admitted trials recreate
the room through the backend's own transport with name R and metadata equal to the call's last nonce: exactly a late
duplicate CreateRoom forward (F-T-016-104).

Positive controls: an eligible join stays; a join while the peer's token mint holds `lockCall` (the probe runs before
`lockCall` since S4, so the mint holds no lock during its probe) stays (F-T-019-107); a stale room on a live call is repaired and both parties rejoin (F-T-019-101); a
delayed old-generation join event does not remove the current participant (F-T-019-108); a lost RemoveParticipant
reply completes on the next list (F-T-019-4).

1. **T1 First connection** (after end, and separately after block). Mint before termination; wait for the commit and
   confirmed initial cleanup. *T1-refused*: B's first connect with the unexpired token is refused; report it. *T1*:
   hold `room_started`, cleanup and sweep; stage the late room; B connects for the first time. Require admission,
   path `join`, confirmed absence ≤ 5 s after admission.
2. **T2 Reconnect** (F-T-019-1, F-T-019-102), timed separately from refusal and from block-path cleanup:
   - *T2a refused*: B connected; cut B's transport; A blocks; cleanup runs normally; B's SDK rejoins and is refused.
     Report prevention (attempt count and times); never counted as a timed removal.
   - *T2b admitted rejoin, mandatory and deterministic*: B connected; cut B's transport; A blocks. Wait for the
     committed block and the block path's own confirmed cleanup (its removal is recorded as path `cleanup` and timed
     on its own). Hold `room_started`, cleanup and sweep; stage the late room; B does a full rejoin with the
     credentials its SDK holds (recording whether original or LiveKit-refreshed), inside their validity: the trial
     runs within 20 s of mint at `LIVEKIT_TOKEN_TTL_SECONDS=60`. Require observed readmission, path `join`, absence
     ≤ 5 s after readmission.
   - *T2c resume*: signal resume or ICE restart into the still-present room with block-path cleanup held. If
     `participant_joined` is delivered, time path `join` as in T2b. If not, document the path as having no join
     event, report it to the orchestrator, then release cleanup and time path `cleanup` separately.
3. **T3 Connected audio, both directions** (F-T-019-111). A and B each publish a continuous tone of a distinct
   frequency and decode the other's frames in memory. After sustained reception, A sends block at t0 and is kept
   deliberately connected and publishing (a non-cooperating blocker device). Require, separately per direction, the
   last non-silent frame by t0 + 5 s, then ≥ 2 s of silence or disconnection, and confirmed room absence. Buffered
   playback is included.
4. **T4 Control plane unreachable.** Cut only backend admin RPCs with a transport fault; webhook, signaling and
   media stay up. Block during tone flow, and in a separate trial attempt a denied join. Confirm the committed safety
   state (even on 503), continued presence, work retained across a backend restart, and `room_cleanup_stuck` at a
   low test threshold. Restore RPCs: removal, silence and reconciled records within one scheduled retry + 5 s.
   Report recovery latency separately.
5. **T5 Late room for an ended call** (F-T-019-3, F-T-016-104): cleanup row backed off to the 30 s cap, join path
   held, stage the late room; absence ≤ 5 s after the `room_started` receipt.
6. **T6 Sweep backstops** (F-T-019-105, F-T-019-103): drop webhooks and admit B into a staged room after block;
   separately suspend B in the DB mid-call with no end or block. Each removal by path `sweep` within one test interval
   (2 s) + 5 s.
7. **T7 `revokeTokenTs` probe** (F-T-019-110): on the project's LiveKit, RemoveParticipant with
   `revokeTokenTs = now` through the same transport, then rejoin with the same token, with and without `nbf` on the
   token. Record admitted or refused. Measurement only: the design does not depend on it.

At least three admitted trials per timed path. Report maxima in ms, sample counts, versions, start and end
definitions, refusals, missing events and outage observations in `services/backend/README.md` and the T-019 worker
report. A missing observation is inconclusive and cannot pass a timing assertion. The 5 s figures are local test
thresholds, never production bounds.

## 7. Implementation slices (F-T-019-112)

The spec's planned slices T-019.1 and T-019.2 stay; each is delivered as a stack of PRs (review protocol: larger
work is a stack). Each PR is at most about 400 changed lines including tests and touches at most one critical area.
The orchestrator confirms this stack in the implementation brief.

| PR | Area | Content | Est. lines |
|---|---|---|---|
| T-019.1a | rooms | generation migration; §4.1 transport; probe and CreateRoom return SID; reserve clears generation | 250–300 |
| T-019.1b | calls | §3 settle stores nonce and optional SID; provisioning fence on `room_cleanup` (accept, `prepareRoom`) | 150–200 |
| T-019.1c | rooms | §1 intake and inbox migration, listener disabled | 300–350 |
| T-019.1d | rooms | §2 decision with generation snapshot, §4.2 removal items, fail-closed path, lock budget, controls (landed as #103, #104 and 1d-iii to 1d-v, §10.5) | 350–400 each |
| T-019.1e | rooms | §4.3 due-now cleanup and `room_started`; §3 stale-SID-bound repair in `cleanRoom` and token route | 300–400 |
| T-019.1f | rooms | §4.5 sweep | 200–250 |
| T-019.1g | config, infra | §1 startup rule and its test; §5 scope, override, reachability checks (no critical area) | 200–250 |
| T-019.2a | tests | harness, admission evidence, attribution controls, T1, T3 | 350–400 |
| T-019.2b | tests | T2a–c, T5 | 300–350 |
| T-019.2c | tests, README | T4, T6, T7, measured numbers, runbook | 350–400 |

Every PR keeps the T-009 and T-016 regressions and runs typecheck, lint, `test:m1` with real services, the repo
gate and required CI, with fresh Astra and Opus reviews. No new dependencies, no `packages/shared` change, no
shared-stack resets. Test-only controls in 1d and 1e are counted in their lines. T-019.1b touches only `calls/`;
every `rooms/` change is in 1a or 1c–1f (F-T-019-202).

## 8. Open risks

- **Ineligibility without end or block** (F-T-019-103): bounded by the sweep (§4.5), not immediate. Ending the call
  through `finishCall` on suspension, ban, consent withdrawal and unfriending touches `consent/**`, `safety/**` and
  moderation, outside T-019's areas. Recommended pre-beta follow-up task.
- **Lock budget** (F-T-019-107): the 5 s budget assumes no live-call lock holder makes more than one 2 s RPC under
  `lockCall`. A later change that adds RPCs under the lock must raise the budget or move them out; T-019.1d's
  concurrent-mint control catches a regression.
- **Identity-addressed removal** (§4.2): a replacement joining between list and remove can be disconnected
  (availability only).
- **Name-addressed DeleteRoom** (§3, D-160; F-T-019-1921, 1942): a delayed or uncertain delete of a stale room can be
  applied after a repair created the fresh generation, and remove it. Like the removal race above, it costs availability
  only (media drops, the next token request rebuilds the room) and breaks no eligibility, consent or privacy rule. The
  fence cannot prevent it because DeleteRoom cannot be bound to a SID. Revisit with T-019 phase 2 numbers, together with
  the self-hosting versus LiveKit Cloud question.
- **Double-late create**: a late duplicate of an older generation landing between a repair's reservation and its
  CreateRoom leaves the repair ambiguous (T-016 `open()` rejects the foreign metadata). It fails closed (no join is
  allowed) until operator reconciliation (§4.6) or the call deadline.
- **`revokeTokenTs`** (F-T-019-110): unknown on self-hosted v1.14.1; T7 measures it and the result feeds the
  pre-beta D-004 revisit.
- **Unverified LiveKit behaviour**, checked in T-019.1g and T-019.2: header and MIME, SID in CreateRoom and
  ListRooms replies, event delivery, ordering and retry horizon, empty-room closing, resume behaviour, host-mode
  socket binding.
- **Sweep timing bounds not met in 1f** (D-169; F-T-019-2024, 2025): the §4.5 cycle bound (a room that stays present is
  decided within one full cycle) fails under page turnover, and the one-interval removal bound fails under slow per-room
  probes (serial `room_started` decisions, four participant workers). Nobody keeps access they should not have except
  through these timing bounds, and the sweep is off by default. Slice 1g must close both, with the phase-2 LiveKit
  numbers, before `LIVEKIT_SWEEP_ENABLED` is on outside development and test.
- F-T-019-7: sweep synthetic joins must get a fresh §2 decision every pass; dedupe only pending removal work (T-019.1f).
- F-T-019-8: automatic repair can reopen R after consent withdrawal; §2 still removes; recheck eligibility first.
- F-T-019-9: participant SID uniqueness across rooms (§4.2) is an unverified assumption; test same-identity replacement.
- F-T-019-10: T5 replays a settled nonce; stage a held first repair forward to exercise the pending nonce (T-019.2b).
- F-T-019-11: a connect with no independent evidence is inconclusive, not refused; require positive rejection evidence.
- F-T-019-203: an outdated probe no longer deletes a new room (§2 snapshot, §3 stale SID); add the interleaving test.
- F-T-019-204: T2b/T2c injector is rtc-node `simulateScenario` (full/signal reconnect); native retry horizon unverified.
- F-T-019-205: SDK 2.20.2 always sets `nbf`, so T7 "without nbf" needs a hand-built JWT; SID uniqueness as F-T-019-9.
- Revisit self-hosting versus LiveKit Cloud revocation before beta with the measured numbers (D-004).

## 9. Round-1 finding index (fix pass 1)

| Finding | Disposition | Where |
|---|---|---|
| F-T-019-1 MAJOR, F-T-019-102 | fixed: mandatory admitted rejoin T2b, refusal and block-path cleanup timed apart | §6 T2 |
| F-T-019-2 | fixed: one merged `LIVEKIT_CONFIG` keeping `auto_create=false` | §5 |
| F-T-019-3 | fixed: new evidence makes cleanup due now | §4.3, §6 T5 |
| F-T-019-4 | fixed: completion only by a successful list | §4.2 |
| F-T-019-5 | fixed: admission evidence for rtc-node 1.2.4 | §6 |
| F-T-019-101 | fixed: stale-room repair, fenced provisioning | §3 |
| F-T-019-103 | addressed by sweep cadence; end-on-transition risk-listed | §4.5, §6 T6, §8 |
| F-T-019-104 | fixed: verified stale events get a fresh SID-bound check | §1 |
| F-T-019-105 | fixed: interval, pass bound, test bound | §4.5, §6 T6 |
| F-T-019-106 | fixed: scope rule plus one LiveKit per test project | §5 |
| F-T-019-107 | fixed: lock budget and concurrent-mint control; residual risk-listed | §2, §6, §8 |
| F-T-019-108 | fixed: removal bound to room and participant SID | §2, §3, §4.2 |
| F-T-019-109 | fixed: T-016 `rpc()` transport only | §4.1 |
| F-T-019-110 | measured question | §6 T7, §8 |
| F-T-019-111 | fixed: both directions | §6 T3 |
| F-T-019-112 | fixed: stack of PRs, each ≤ ~400 lines, one critical area | §7 |
| F-T-019-113 | not a design finding (decision log), ignored per brief | — |
| F-T-016-104 | closed by `room_started` due-now plus join check; measured | §4.3, §6 T2b, T5 |

## 10. Phases, deadlines and late completions (D-125, revised under D-128)

Design consult after three Astra rounds (D-122 → D-125), revised once after the #105 round-1 reviews (D-128). Rounds
1–3 traded one timing bug for another because one timer (`within()`) did two jobs: it told the caller when to stop
waiting and decided whether a transaction may commit. Clearing it before commit unbounded the `cleanRoom` dispatch
after commit (F-T-019-1231); racing a record write against it hid the alert of a late commit (F-T-019-1232). The
rules below keep the jobs apart. No `packages/shared` or config change.

### 10.1 Phases (webhook handler; `retryInbox` per item, which has no P0 and starts D at the item's start)

t_v is the monotonic time at which the handler holds a verified, projected item (§1). Body reading and JWT
verification come before t_v and are bounded by the size cap, not by this table. Every deadline is a monotonic
instant.

| Phase | Work | Caller waits until | If the deadline passes first |
|---|---|---|---|
| P0 intake | acquire, BEGIN, insert, COMMIT of the inbox row | D = t_v + `JOIN_CHECK_LOCK_WAIT_MS` (5 s) | fail closed (P3, P4 from memory), 503; never P1 for this request (R3) |
| P1 decide | snapshot read, probe RPC, decision transaction up to the gate | the same D | check error: fail closed; the transaction can no longer commit (R4) |
| P2 commit | COMMIT of a decision that passed the gate | Dc = t_gate + `COMMIT_WAIT_MS` (2 s) | uncertain commit, a check error: fail closed; the COMMIT may still land (R6) |
| P3 remove | §4.2 pass from the target in memory | Dr = t_P3 + `REMOVAL_PASS_BUDGET_MS` (5 s) | pass is "not done"; no further RPC (R8) |
| P4 record | bookkeeping, or the fail-closed chain (upsert, postpone, claim) | Dw = t_P4 + `RECORD_WRITE_BUDGET_MS` (2.5 s) | caller stops; the chain runs on (R9) |
| P5 detached | `deliver.required` work (room cleanup), delivery jobs | never awaited | not applicable (R7) |

t_gate, t_P3 and t_P4 are the observed monotonic times at which each phase starts. Check path: P0–P2, then (denial
or resumed removal item) P3, P4, answer 204. Error path: from any failed or late P0–P2, P3 then P4, answer 503. The
response is sent by t_v + 5 + 2 + 5 + 2.5 = 14.5 s at the defaults, plus event-loop lag at the four phase starts. It
never includes P5 or a late write. A shorter LiveKit sender timeout is harmless: redelivery is not relied on (§1).

### 10.2 Rules (each is asserted in §10.4)

- **R1 Observed time decides.** A reply counts as within a deadline only if the continuation that receives it reads
  `clock.now() < deadline` (strict; a tie is late). A timer callback only wakes a caller that is still waiting. It
  never decides, and the order in which a reply and a callback are delivered does not matter (F-T-019-1305).
- **R2 One armed bound.** Every caller await is covered by exactly one armed deadline from the table. A deadline is
  cleared only by arming the next phase's deadline, or when the caller's wait ends (F-T-019-1301, 1321).
- **R3 Intake shares D.** P0 runs under D. Intake success observed before D leads to P1 with the same D. An intake
  error, or D first (including a COMMIT whose reply never arrives), means fail closed and 503. A later intake success
  never starts a decision for this request: its pending/check row is left to the P4 upsert (R9) or to `retryInbox`.
- **R4 Commit gate.** A transaction that can write a decision (the snapshot transaction on the `ignored` path, and
  the decision transaction) sends COMMIT only if a synchronous gate, as the last step with no await after it, sees
  `now < D`. Otherwise it throws and rolls back. Lock and statement timeouts are still refreshed to the remaining
  budget, but the gate guarantees that no late decision commits (F-T-019-1201, 1111).
- **R5 Commit wait.** Passing the gate re-arms the caller's timer to Dc and never just clears it. A COMMIT success
  observed before Dc returns the outcome. An error, a lost reply, or success observed at or after Dc is a
  `JoinCheckError`, and the caller fails closed (§1, "uncertain commit").
- **R6 A late decision COMMIT stands.** At its commit, an `allowed` or `ignored` decision leaves the row done. A
  denial leaves it pending/remove, plus a due `room_cleanup` row if the call is not accepted (an accepted call
  denied for a bad participant gets none). After that, any removal pass whose list succeeds may complete the row
  (done), including the fail-closed chain waiting on the row lock. P5 may delete or postpone the cleanup row. The
  fallback upsert never completes a row and never turns `remove` into `check`. `ignored` with fail closed is the
  §5 qualifier (F-T-019-1324).
- **R7 Post-commit work is detached.** `change()` dispatches the registered work once when the client receives the
  COMMIT success reply, on time or late, and never under a caller deadline. With a lost reply nothing is dispatched,
  and the committed `room_cleanup` row is left for `retryRoomCleanup` (D-001). P5 owns its errors (T-016 postpone and
  alert; a thrown error is counted). Its alert keeps T-016's crash window (F-T-019-1307, 1325: backlog). P3 never
  waits for P5 or for a lock that P5 takes (1231).
- **R8 Removal pass.** P3 starts at once from the target in memory (F-T-019-1208). It reads the clock before every
  RPC and on every reply. After Dr it issues no RPC and uses no reply (an "absent room" observed at or after Dr is
  still "not done"). Only a successful list completes an item (§4.2).
- **R9 Record chain.** P4 is an ordered chain of steps, one transaction each, every statement capped (lock and
  statement timeout of `RECORD_STATEMENT_TIMEOUT_MS`, 2 s; pool acquire capped as in `app.ts`). The caller waits
  until Dw. The chain runs past Dw until its first step that fails or has an unknown outcome (error, timeout, pool
  error, or a client-side expiry, R13). No step runs after that one, and committed steps stand.
  - Check path (the row is known pending): complete, or fresh check plus complete in ONE transaction, or postpone
    plus claim. A stopped chain leaves the row pending and due for `retryInbox`.
  - Fail-closed chain: U (the idempotent upsert of the item as pending/remove), then postpone plus claim. If U fails
    or is unknown, the target goes to the retention set (R10). If U commits and a later step stops, the pending row
    is due for `retryInbox`. Example: a late denial holds the row lock past U's cap, U times out, so the target is
    retained. The retention retry's U then finds pending/remove (a no-op) or done, and drops the entry (F-T-019-1322).
- **R10 Unpersisted removals are retained (F-T-019-1302).**
  - What: a process-local set, keyed by event id and capped at `MAX_UNPERSISTED_REMOVALS` (256), of verified targets
    whose U failed or is unknown.
  - Retry: each entry retries on its own backoff (1 s, growing to 30 s): a P3 pass, then U. The app instance owns the
    retry timers (D-138). On app close in production the timers are cleared and the remaining entries are
    discarded with the close alert; with `DEPLOY_ENV=test` only, close first awaits `drainDetached()`, which runs
    every pending retry to its end, and then clears the timers (so AT-1302 runs verbatim). Every retry is bounded by
    R13. A U that expires counts as unknown, and the entry keeps its backoff and alert progress.
  - Exit: an entry leaves the set only when a pass finishes done or a U commit is observed.
  - Alert clock: an entry carries its first-seen wall time (taken at t_v) and its attempt count. When U persists it,
    the row gets `received_at = least(existing, first-seen)`, `attempts = greatest(existing, entry attempts)` and
    `alerted = existing OR entry alerted`. So saving an entry never resets its alert clock (F-T-019-1363).
  - Outage-alert rule (F-T-019-1342): an alert owed by an entry must not depend on the process surviving until the
    threshold. So the fixed-code alert `livekit_removal_unpersisted` (aggregate count, no identifiers) is raised once
    each time:
    - an entry is admitted;
    - a target is refused because the set is full (overflow);
    - entries are discarded at app close (the number discarded).

    The admission alert is raised before any later step can fail, so a crash or restart after admission cannot lose
    it, and no durable marker is needed.

    While an entry lives, it also raises `room_cleanup_stuck` at the configured attempts or age (§4.5), once per
    entry. An entry discarded by a restart before that threshold is covered by its admission alert. For an
    unpersisted entry, the admission alert replaces "preserved across restart". The operator reads
    `livekit_removal_unpersisted` as: a verified join could be neither removed nor recorded; after the database
    recovers, confirm that the §4.5 sweep has run.
  - Backstop: on overflow, on a restart, or during storage loss (when nothing can be decided or written), the §4.5
    sweep re-decides every connected participant within one cycle after the database and control plane return. That
    is within D-004's accepted outage gap. No timer and no alert settles an entry (D-001).
  - Duplicates: a late duplicate or intake commit is reconciled by U's conflict rule.
- **R11 Alert: at least once; exactly once per committed claim.** The transaction whose claim statement (`UPDATE …
  SET alerted = true … WHERE NOT alerted … RETURNING`) returns a row calls `warnRoomCleanup()` right after that
  statement and before its COMMIT, whether or not the caller still waits. There are three cases (F-T-019-1306):
  - K+ (commit): one warning.
  - K− (confirmed rollback): `alerted` stays false, and the next eligible claim warns again.
  - K~ (lost reply, server committed): the client sees an error, `alerted` is true, and later claims return no row.

  The guarantee covers the call to `warnRoomCleanup()`, not durable log delivery (F-T-019-1232, 1204).
- **R12 Every schedule ends somewhere safe.** Each schedule leaves a done row, a pending row retried by
  `retryInbox`, an R10 entry, or (on overflow, restart or storage loss) the sweep backstop. In the last case the
  R10 `livekit_removal_unpersisted` alert has already been raised. Pending rows never age out. No deadline deletes,
  completes or settles a record (D-001).
- **R13 Every database call expires on the client (F-T-019-1341, 1361).** A server-side cap cannot end a client
  that waits for a reply which never arrives, so the client sets its own expiry.
  - Expiry rule: every query (including BEGIN, SET, COMMIT and ROLLBACK) carries a node-postgres `query_timeout`
    equal to that query's server cap plus `CLIENT_EXPIRY_MARGIN_MS` (500 ms). Control statements use their own
    transaction's cap: the record-statement cap for intake and record steps, and the decision transaction's
    statement cap for its COMMIT. So a late decision COMMIT reply (R6, AT-late-commit) is still received. Pool and client defaults in `app.ts`: `statement_timeout` 12 s and `query_timeout` 12.5 s
    for any query without its own cap (D-141: the default must exceed the longest legitimate row-lock hold, T-016
    `cleanRoom`, about 10 s). `migrate()` sets its own longer server cap (`SET LOCAL`) and a matching expiry.
  - On the server side: `idle_in_transaction_session_timeout` is 30 s (above T-016's longest legitimate holder,
    `cleanRoom`, which holds the call lock across at most about 5 RPCs of 2 s). So a session whose client vanished
    releases its row locks, for example the unique key of a lost intake. `keepAlive: true` with a 5 s initial delay
    lets the OS detect a dead peer on idle pooled sockets.
  - On expiry: an expiry is "unknown" (R9). `transact()` destroys the client (`release(error)`) and never returns
    it to the pool. A reply can never arrive on a destroyed client, so a late outcome is reconciled only by
    idempotent writes: U's conflict rule, or `retryInbox`.
  - Bound: every database call settles (ok, fail or unknown) within its cap plus 0.5 s of being sent. Every acquire
    settles within `connectionTimeoutMillis` (2.5 s). So every step, R10 retry and transaction ends within the sum of
    its calls' expiries, and no await on the database stays pending.
  - Pool exhaustion: the pool keeps node-postgres's default size (10). An expired client frees its slot at once, so
    exhaustion lasts at most one expiry after the last call was sent (12.5 s at the defaults, D-141; longer only for an
    explicitly longer decision cap). While the pool is exhausted, an acquire fails at 2.5 s with nothing sent, which
    counts as a fail:
    - the check path fails closed;
    - a failed U creates an R10 entry, whose admission alert is raised;
    - an R10 retry counts an attempt;
    - `retryInbox`, `retryRoomCleanup` and the sweep skip that pass and resume as slots free up.

### 10.3 Late completions in one place

| Late event | Committed? | Accounted for by |
|---|---|---|
| intake COMMIT after D, or never replied | maybe | R3; the U conflict rule or `retryInbox`; no second decision |
| decision statement after D | no: the gate throws, ROLLBACK | R4 |
| reply observed at or after a deadline, before the timer callback | treated as late | R1 |
| decision COMMIT after Dc / lost reply | yes / yes | R6; P5 once (R7) / P5 none, `retryRoomCleanup` |
| RPC reply after Dr | effect at LiveKit only | R8 |
| record step after Dw, or failed | yes, or no | R9; R10 when U is not known to be committed |
| database call whose reply never arrives | maybe | R13: unknown at its expiry, client destroyed; R9, R10 |

### 10.4 Schedule test design

**Harness (no DB, `src/join-schedule.test.ts`).** Phase control lives in `rooms/join-phases.ts`, which takes a
`Clock`. The fake clock separates `advance(t)` (time passes, no callback runs) from `deliver(timer)` (the callback
runs). So every boundary X is two events, ADV(X) and then FIRE(X), and a reply event observes whatever time the
clock shows. Controllable promises (`Deferred`) model: intake COMMIT, gate reached, decision COMMIT, detached work,
each RPC reply, each record step, and each claim. A step outcome is ok, fail (confirmed error), unknown (lost reply;
the fake store applies the commit) or silent (never replies; the R13 expiry ends it as unknown and destroys the
client). For E, the fake store has a per-row lock: a step on a
locked row waits for the holder's COMMIT or for its own cap. An enumerator generates every permutation of a family's
events, drops those that break causal constraints (FIRE after ADV; COMMIT after its step; no event after it is
impossible), fires them with a `setImmediate` flush in between, and compares the observations with an oracle written
from R1–R13. The observations are: settle time and value, COMMIT or ROLLBACK sent, registered and dispatched work,
RPCs, warnings, R10 entries, destroyed clients and store state.

| Family | Events | Expected |
|---|---|---|
| A0 intake | I+, I−, I∞ (never replies); ADV/FIRE(D) | P1 iff I+ is observed before ADV(D); otherwise 503 with one fail-closed run, and a later I+ starts no decision (R3) |
| A decide | G; ADV/FIRE(D); C+, C−, C~, C∞; ADV/FIRE(Dc); X ok, fail or ∞; for allowed, denied, ignored | an outcome iff C+ is observed before ADV(Dc) (R1, R5); D before G means ROLLBACK and no dispatch (R4); dispatch equals registered work (none for ignored) iff the C+ reply is received, at any time; C~: fail closed, no dispatch, cleanup row due (R7); response time is identical for X ok, failed or ∞ |
| B removal | list and remove replies (ok, fail, hang); ADV/FIRE(Dr) | no RPC after ADV(Dr); an absent list observed between ADV(Dr) and FIRE(Dr) is "not done" (R8) |
| C chain | U, S or S0, K, each ok, fail, unknown or silent; ADV/FIRE(Dw) and each call's expiry | the chain stops at the first fail or unknown (R9); a silent call is unknown exactly at its expiry, with its client destroyed (R13); U fail, unknown or silent creates an R10 entry with one admission alert; warnings per R11 for K+, K− and K~; settle at the earlier of chain end and FIRE(Dw) |
| D claims | (i) an already eligible, unclaimed row, claimers P1 and P2; (ii) threshold crossing (attempts 0, threshold 2, a young row); (iii) R10 entries, including a retry whose U is silent; (iv) an entry persisted after k attempts | (i) P1 K+ or K~: P2 S0, one warning; P1 K−: P2 S, two. (ii) S0 K+ then S K+: 0 then 1 warning. (iii) one admission alert and at most one `room_cleanup_stuck` per entry; a silent retry still advances attempts and backoff. (iv) the row keeps first-seen and k attempts (R10 alert clock) |
| E cross-phase | ended call; late C+ interleaved with fail-closed lists, U, postpone, claim and X under the row lock | the store state at commit and the eventual store state, per R6, R9 and R10 (below) |

Family E has five cases, each with a separate oracle:
- E1: a failed list, and C+ lands within U's cap. U is a no-op and postpone runs, so the row ends pending/remove with
  attempts + 1.
- E2: the same, but C+ lands after U's cap. U fails, so the target is retained in R10. The retention retry's U is a
  no-op and drops the entry, and the row stays pending/remove.
- E3: an absent room. Complete waits on the row lock, then C+ commits, and the row ends done (legal, F-T-019-1303).
- E4: X confirms absence, so the cleanup row is deleted. With X held, the cleanup row stays.
- E5: C~ (lost reply). Nothing is dispatched and the cleanup row stays due.

**DB acceptance tests (real Postgres).** These are committed first and verbatim, and each fails on #104:
- F-T-019-1231: AT-1231a and AT-1231b, from `s1d-r3-astra-103.patch` and `s1d-r3-astra-104.patch`.
- F-T-019-1232: AT-1232, from `s1d-r3-astra-104-alert.patch`.
- F-T-019-1111: AT-1111, from `s1d-od-opus-probe.patch`.
- AT-1301, AT-1302 and AT-1305, from `pr105-astra-schedules.test.ts`.

That file's 1303 and 1304 cases pass on #104 and are kept as regression tests for the corrected oracles. New tests:
- **AT-1231b+.** The response and the removal are both observed while the holder still holds the call lock.
- **AT-intake-late.** A held intake COMMIT that later succeeds starts no second decision. One that later fails
  leaves an R10 entry that becomes pending/remove after the database recovers.
- **AT-late-commit.** A one-shot deferred constraint trigger (a latch row consumed on its first firing, on
  `livekit_inbox` updates from a pending `check` row only) delays only the decision's COMMIT past Dc. Intake and P4
  are not delayed. There are three variants:
  - (a) An ended call, with `rooms()` failing and P5 held by a call-lock holder. At commit, and after the chain, the
    row is pending/remove with its cleanup row.
  - (b) An ended call with an absent room. The row eventually ends done.
  - (c) An allowed decision. The row is done, with one `fail_closed` removal.
- **AT-removal-deadline.** `participants()` never resolves. The check settles within Dr + Dw, no `remove` is
  issued, and the row is pending/remove with one postpone.
- **AT-silent-call (R13).** A pool client whose U never replies is unknown at its expiry and destroyed, never
  released. The target gets an R10 entry. After `max` such clients, a fresh acquire still succeeds once the expiries
  pass. A held, idle-in-transaction intake session is ended by the server, and the next U commits.
- **AT-r10-alerts (R10).**
  - Admission raises one `livekit_removal_unpersisted`.
  - A full set raises it for the refused target.
  - App close raises it with the number of discarded entries.
  - An entry at 4 attempts and 59 s that persists keeps them, so `room_cleanup_stuck` comes at the threshold.

Every existing test stays. Teardown awaits a test-only `drainDetached()`, which is rejected outside `DEPLOY_ENV=test`.
It drains P5 work, chains that ran past Dw, and R10 timers, so the verbatim patches need no `JoinControls`.

### 10.5 Implementation slices (D-128: stacked on #104, the whole 1d stack is gated and merged together)

#103 and #104 stay as reviewed. Each new PR is about 400 changed lines at most, touches only the `rooms` critical
area (plus the non-critical `delivery.ts`, `db.ts` and `app.ts`), and gets fresh Astra and Opus reviews.

| PR | Code | Tests | Est. lines |
|---|---|---|---|
| T-019.1d-iii | `join-phases.ts` (`Clock`, observed-time deadlines, gate and commit wait) replaces `within()`; webhook intake under D; `change()` gets an optional `detach` sink so it resolves at COMMIT; `drainDetached()` | AT-1231a/b/b+, AT-1111, AT-1301, AT-1305, AT-intake-late (no-second-decision half), AT-late-commit (c) | about 400 |
| T-019.1d-h | the shared no-DB harness (`join-schedule.test.ts`): fake clock with ADV/FIRE, `Deferred`, the enumerator and the oracle skeleton; test-only, on top of 1d-iii's `Clock` (F-T-019-1364) | A0, A | about 250 |
| T-019.1d-iv | the R8 deadline (`REMOVAL_PASS_BUDGET_MS`); one `recordWrite` chain for `finishRemoval` and `failClosed` that stops on failure (R9); `postpone` calls `warn` inside the claim (R11); the R10 retention set and all three `livekit_removal_unpersisted` triggers (admission, refusal when full, app close with the count; D-138) | B, C, D; AT-1232, AT-1302, AT-1304, AT-removal-deadline, AT-intake-late (R10 half), the first three AT-r10-alerts bullets | about 400 |
| T-019.1d-iv-b | R13: per-query expiry, the `app.ts` pool and session settings, and `transact()` destroying expired clients (`db.ts`, not a critical path); the R10 alert clock carried on save (F-T-019-1363; D-138) | C and D rows for silent calls and alerts; AT-silent-call, the fourth AT-r10-alerts bullet | about 300 |
| T-019.1d-v | the fake store with row locks; family E | E; AT-late-commit (a, b), AT-1303 | about 300 |

Stack order: iii, h, iv, iv-b, v. Content is not moved between 1d-iii and 1d-iv; only the harness moves out of iii.

Out of scope: F-T-019-1307 and F-T-019-1325 (T-016 `cleanRoom` warns after COMMIT, so a crash there loses the
alert) go to the backlog as out-of-diff (D-128).

## Implementation notes (1d stack)

What the 1d stack settled where the design page (section 10 above: phases, deadlines, R1 to R13) left room. Section 10
above is the design; these notes are the decisions it refers to.

- **R10 timer owner (D-138).** The app instance owns the R10 retry timers, as R10 states; the close alert with the
  discarded count also fires in test mode, after the `drainDetached()` drain (F-T-019-1831).
- **Where `livekit_removal_unpersisted` is raised (D-138).** Slice 1d-iv raises it for all three triggers: admission of
  an entry, refusal because the set is full, and app close. Slice 1d-iv-b added R13 (per-query client expiry, pool and
  session settings, expired clients destroyed) and the R10 alert clock carried when an entry is saved (`received_at`
  least, `attempts` greatest, `alerted` or).
  Section 10.5 already carries this split.
- **Database caps (D-141).** The app-wide default statement cap is 12 s and the client expiry 12.5 s (cap plus 500 ms), so
  it exceeds the longest legitimate row-lock hold (T-016 `cleanRoom`: five 2 s LiveKit calls under the call lock). The
  join path keeps its own explicit caps (decision, commit and record writes of section 10). Pool exhaustion is bounded
  by one 12.5 s expiry.
  Section 10's R13 already states 12 s and 12.5 s per D-141.
- **Runbook: `livekit_removal_unpersisted` (F-T-019-1394).** It carries only an aggregate `count`, never identifiers. It
  means a verified `participant_joined` could be neither removed from LiveKit nor recorded in the database: an entry was
  admitted to the process-local set (the upsert failed, or the participant was removed but a replacement with the same
  identity could not be queued for its own fresh check, F-T-019-1581; then the person at risk is the unchecked
  replacement, not the original participant), a target was refused because the set holds 256, or the app closed with
  entries still held. The set is not durable, so a restart loses the entries. Recovery: restore database and LiveKit
  connectivity, then confirm that the §4.5 sweep has run a full cycle; it re-decides every connected participant and
  removes the ineligible ones. No timer or alert settles an entry. A later `room_cleanup_stuck` for the same target is
  the same incident, not a second one.

## Implementation notes (1e)

- **Due now (4.3).** `queueRoomCleanup(…, staleSid?)` inserts or sets `retry_at = clock_timestamp()` and keeps `attempts`,
  `created_at` and `alerted`. It sets `stale_sid` to the argument, so a call that ends or is blocked unbinds a repair row
  and any room is closed. `cleanRoom` also treats a stale SID on a call that is no longer accepted as unbound.
- **`room_started`.** Handled by the same inbox processing as a join (snapshot, probe, lock, retry when outdated). A call
  that is not accepted skips the probe. A probe error is a check error: the row stays pending and `retryInbox` retries it
  (backoff and alert as for any pending item), there being no participant to remove.
- **"Deletes nothing, re-evaluates that room as a fresh `room_started`" (3, step 2).** `cleanRoom` writes a `room_started`
  inbox event for the probed SID, backs the row off (attempts, age and alert are kept) and, once its locks are released,
  runs the real decision, so expiry and lock order are the decision's. That decision binds the row to the probed room and
  makes it due now, or drops it when the room is the retained generation. An event that cannot run now stays a pending
  inbox row for `retryInbox`. The delete is bound to the recorded SID: after the removals `close(…, onlySid)` probes again
  and rejects if the room was replaced (F-T-019-1922).
- **`room_started` commit (R4, R5).** A decision that writes (`done`) is gated like a join decision (F-T-019-1923). A failed
  retry's postpone and alert go through the bounded `recordWrite` chain (F-T-019-1924).
- **Token route.** It fences on any `room_cleanup` row (503, after the eligibility check), starts the repair for a present
  stale room, and passes the probed SID to `settleRoomProvisioning` (the #87 backlog item: without it a settled call has
  no SID and would read as stale).

## Implementation notes (1f)

- **Sweep (4.5).** `rooms/sweep.ts`: `sweepPass` lists rooms once (a failed listing throws and changes nothing), keeps the
  rooms that are calls in this database (`own_calls`; orphans and the scope setting are T-019.1g), takes
  `LIVEKIT_INVENTORY_ROOMS_PER_PASS` of them in name order after the cursor in `livekit_sweep_cursor` (migration 017;
  a scheduling hint only), and moves the cursor after the batch. `startSweep` runs a pass at startup and every
  `LIVEKIT_INVENTORY_INTERVAL_SECONDS`, one at a time (`LIVEKIT_SWEEP_ENABLED`, default off; the startup rule is 1g).
- **Fresh decision per pass (F-T-019-7).** Each room gets a `room_started` inbox row (an outstanding retry for the same room
  and SID is run again, not stacked) and each listed participant a `participant_joined` check row with a fresh `swp_` id, so a
  completed earlier decision never stands in for this pass and a pending removal never skips the decision (expiry, cleanup).
  Only the removal work is deduplicated, where it is committed: a sweep denial finds another pending removal item for the
  same (room SID, participant SID) under the call lock and completes its own row instead of adding a second. This replaces
  the design's "keyed by (room SID, participant SID)" for sweep checks; `queueFreshCheck` keeps its key. The fail-closed
  path (a check that errors, or a check row that cannot be written) uses the same lookup under the call lock before it
  adds a removal item (F-T-019-2061, 2081).
- **Observation (F-T-019-2021).** The participants of a room are listed between two probes by name that must return the same
  SID (else listed again, then skipped as unknown); the check rows carry that SID, not the SID of the pass's single listing.
  A check row that cannot be written removes the participant through the fail-closed path (F-T-019-2026).
- **Cycle and time (F-T-019-2024, 2025: partial, gates for 1g under D-169).** With nothing after the cursor the pass wraps
  to the top. The room_started decisions run in name order; the per-room participant listing and decisions overlap, four
  rooms at a time. This does not meet the cycle bound under page turnover or the one-interval removal bound under slow
  probes (§4.5, §8); 1g closes both before the sweep is enabled outside development and test.
- **Deletes.** The sweep never calls DeleteRoom. It reuses the 1e `room_started` rules, so a stale room of a live call is
  repaired only through the cleanup bound to the SID probed in that decision, and an ended call's room is closed by
  `cleanRoom`. It adds no name-addressed delete of a live call's room and does not change the D-154 exposure.

## Implementation notes (1g-ii)
- `infra/docker-compose.webhook.yml` is applied only by T-019's own Compose project: it declares `name:
  ${YAARIAN_WEBHOOK_STACK:?...}`, so Compose refuses to render it without a project name (it can never reach the shared
  default project). Use `docker compose -p "$YAARIAN_WEBHOOK_STACK" -f infra/docker-compose.yml -f
  infra/docker-compose.webhook.yml`, the media profile and the T-021 port variables.
- `services/backend/src/webhook-stack.test.ts` runs against that project. It is skipped only when `YAARIAN_WEBHOOK_STACK`
  is completely unset. If it is set it must name a `yaarian-t019-*` project with its three port variables
  (`YAARIAN_LK_PORT`, `YAARIAN_LK_UDP`, `YAARIAN_WEBHOOK_PORT`), and the one LiveKit container is checked (host network,
  no published ports, the merged config, `auto_create` false) before any room operation; anything else fails fast.
- Measured on LiveKit v1.14.1, Linux host networking: `bind_addresses` and `--bind` only govern signaling. With only
  those, RTC UDP bound every interface address (the docker bridges and the host's own network interface) and RTC TCP
  bound `[::]`. Loopback needs `rtc.interfaces.includes: ["lo"]` and `rtc.ips.includes: ["127.0.0.0/8"]` (on WSL2 `lo`
  also carries a non-loopback alias address, which is why the second filter is needed), and RTC TCP is off
  (`rtc.tcp_port: 0`), so media is UDP only. The result is exactly two listening sockets, `127.0.0.1:<YAARIAN_LK_PORT>`
  (TCP) and `127.0.0.1:<YAARIAN_LK_UDP>` (UDP); `YAARIAN_LK_TCP` is unused in this project. The test inspects the
  container's sockets at idle and again while two participants exchange audio, then probes the signaling TCP port and
  the RTC UDP port on a non-loopback address of the host and requires them to be refused.
- The §1 header and media type check passes on v1.14.1: one `Authorization` header (no `Authorize`) and
  `Content-Type: application/webhook+json`.
- Delivery: LiveKit retries each webhook about 5 times over about 15 s, so a listener that binds this port can receive
  stale events from earlier rooms. The tests assert on the event of the room they created, never on exact inbox contents.

## Implementation notes (T-041 S4c)
- LiveKit keeps one queue for each room and retries inside it (v1.14.1, read in `livekit/protocol`
  `webhook/resource_queue.go` and `resource_url_notifier.go`, not measured): an event that we answer 503 holds up those
  behind it, and one that has waited more than 30 s is dropped (D-354). So `participant_left`, which now closes a practice
  call's attendance row, is answered 204 also when that write fails.
- `attendance_unwritten` (fixed code): an attendance row could not be opened or closed; it removes nobody, and the operator
  checks the database if it keeps appearing (also seen for a friend call's leave, which has no row). A closing pass of the
  maintenance step that fails logs the plain `internal` of a failed step instead. `join_refused` with a `reason`: the rule
  refused a practice join and the person is being removed; the operator acts only when one reason keeps repeating.
- The person comes before the record: a join with less than 1,000 ms of `JOIN_CHECK_LOCK_WAIT_MS` left writes no row and
  logs `attendance_unwritten`, so a budget set below that writes no rows at all. The row, the leave and the closing pass
  each give up a locked table after 250 ms. The closing pass takes at most 200 rows at a time, so that a backlog cannot
  outgrow its time limit, and leaves a row that somebody else holds to a later pass.
- Accepted for M1: about 70 leaves at the same moment while `call_attendance` is locked can still cost a friend's join its
  check, and that friend is then removed.
