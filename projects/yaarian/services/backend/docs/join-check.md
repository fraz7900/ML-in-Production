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
2. **Probe before locks**: read the call's retained generation (`room_nonce`, `room_sid`, pending rows) without a
   lock, then `rooms([R])` (§4.1) returns the current room's SID and metadata, absence, or an error. An error is a
   check error (§1). Under the lock (step 3), if the retained generation differs from that snapshot, the probe is
   outdated: retry from step 2 within the lock budget; no RPC runs under the lock (F-T-019-108).
3. **Lock** with `lockCall` (ordered account locks, then call row), `expireCall` with fresh DB time, final
   `dbNow < callDeadline`. Expire and queue cleanup if the deadline passed. Lock wait budget (F-T-019-107):
   `JOIN_CHECK_LOCK_WAIT_MS`, default `2 × RPC_TIMEOUT_MS + 1000` (5 s). On the T-016 head the only live-call lock
   holders that make an RPC (token route and `prepareRoom`) hold the lock across one 2 s probe; `cleanRoom` holds it
   longer, but only for calls whose joins are denied anyway. A lock timeout retries the check within the budget;
   only an exhausted budget is a check error.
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

### 4.5 Retry, alert and inventory sweep (F-T-019-105, F-T-019-103)
- Retry uncertain work with T-016's increasing delay capped at 30 s. Raise fixed `room_cleanup_stuck` at the
  configured attempts or age (defaults 5 or 60 s), preserved across restart. Delays only schedule; no timer, token
  expiry or alert clears a record.
- When `LIVEKIT_SWEEP_ENABLED` (required outside dev/test, §1), sweep at startup and every
  `LIVEKIT_INVENTORY_INTERVAL_SECONDS` (default 15; tests use 2). One pass: one
  `rooms([])` listing, then at most `LIVEKIT_INVENTORY_ROOMS_PER_PASS` (default 50) in-scope rooms in name order from
  a persisted cursor. Each room goes through the `room_started` rules; each listed participant goes through the §2
  decision as a synthetic join keyed by (room SID, participant SID), so repeated passes add no duplicate items. A
  full cycle is ⌈in-scope rooms / 50⌉ passes. A failed listing is unknown, never absence.
- Bound: a connected participant whose join event was lost, stale, malformed or oversized, or who became ineligible
  without an end or block (suspension or ban, consent withdrawn, unfriended), is removed within one full cycle plus
  removal time. At M1 scale (single instance, under 50 live rooms) that is one interval: ≤ 15 s + removal.

### 4.6 Operator runbook (backend README)
List pending cleanup, provisioning and inbox rows in a restricted DB session (`room_reconciliation` view plus inbox
counts); inspect attempts and latest probe; restore callback, key, DB and admin connectivity; re-drive the sweep.
Ambiguous or legacy creates follow T-016's procedure: isolate and drain senders, obtain positive proof that no
forward remains, release, delete, confirm absence; without proof retain and escalate. Close only with no pending rows
for resolved targets and a clean sweep.

## 5. Scoping and local Compose (F-T-019-106, F-T-019-2)

- **Scope rule in the backend.** `LIVEKIT_ROOM_SCOPE` is `own_calls` or `exclusive`. Config validation requires
  `exclusive` in staging and production, where each environment has a dedicated LiveKit (§1); dev and test default
  to `own_calls`. In `own_calls` the backend acts only on rooms whose name is a call id in its own database: other
  rooms are ignored by the webhook (204, count) and skipped by the sweep, and orphan cleanup is off. Call ids are
  random opaque ids, so two databases never share one. No backend can remove another suite's participants or delete
  its rooms.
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

Positive controls: an eligible join stays; a join while the peer's token mint holds `lockCall` with the probe delayed
to 1.9 s stays (F-T-019-107); a stale room on a live call is repaired and both parties rejoin (F-T-019-101); a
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
| T-019.1d | rooms | §2 decision with generation snapshot, §4.2 removal items, fail-closed path, lock budget, controls | 350–400 |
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
- **Double-late create**: a late duplicate of an older generation landing between a repair's reservation and its
  CreateRoom leaves the repair ambiguous (T-016 `open()` rejects the foreign metadata). It fails closed (no join is
  allowed) until operator reconciliation (§4.6) or the call deadline.
- **`revokeTokenTs`** (F-T-019-110): unknown on self-hosted v1.14.1; T7 measures it and the result feeds the
  pre-beta D-004 revisit.
- **Unverified LiveKit behaviour**, checked in T-019.1g and T-019.2: header and MIME, SID in CreateRoom and
  ListRooms replies, event delivery, ordering and retry horizon, empty-room closing, resume behaviour, host-mode
  socket binding.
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

## 10. Phases, deadlines and late completions (D-125; F-T-019-1231, F-T-019-1232)

Design consult after three Astra rounds (D-122, answered by D-125). Rounds 1–3 traded one timing bug for another
because one timer (`within()`) did two jobs: it told the caller when to stop waiting **and** it decided whether a
transaction may commit. Clearing it before commit (the 1201 fix) removed the bound on everything after commit,
including the required `cleanRoom` dispatch in `change()` (1231). Racing a record write against it hid the alert of
a write that committed late (1232). The rules below keep the two jobs apart. No `packages/shared` or config change.

### 10.1 Phases of one check (webhook handler, and `retryInbox` per item)

| Phase | Work | Bound the caller waits for | When the bound fires |
|---|---|---|---|
| P1 decide | pool acquire, snapshot read, probe RPC, decision transaction up to the commit gate | D = start + `JOIN_CHECK_LOCK_WAIT_MS` (5 s) | caller stops (check error); the transaction can no longer commit (R2) |
| P2 commit | COMMIT of a decision that passed the gate | Dc = gate + `COMMIT_WAIT_MS` (2 s, = `STATEMENT_SLACK_MS`) | caller stops (uncertain commit, a check error); the COMMIT may still land (R4) |
| P3 remove | §4.2 pass from the target in memory | Dr = pass start + `REMOVAL_PASS_BUDGET_MS` (5 s) | pass result "not done"; no further RPC (R6) |
| P4 record | complete or fresh check, or postpone + alert claim; fail-closed upsert + postpone + claim | Dw = start + `RECORD_WRITE_BUDGET_MS` (2.5 s, today's fallback budget) | caller stops; the write chain runs on (R7) |
| P5 detached | `deliver.required` work (room cleanup) and delivery jobs registered by the decision | none: the caller never awaits it | not applicable (R5) |

Check path: P1, P2, then (denial or resumed removal item) P3, P4, answer 204. Error path (any check error in P1 or
P2, or an intake failure): fail-closed P3, P4, answer 503. Worst-case response D + Dc + Dr + Dw = 14.5 s at the
defaults; it never includes P5 or a late write. A shorter LiveKit sender timeout is harmless: redelivery is not
relied on (§1).

### 10.2 Rules (each one is asserted in §10.4)

- **R1 One armed bound.** Every await of the caller is covered by exactly one armed deadline from the table. A
  deadline is cleared only by arming the next phase's deadline, or when the caller's wait ends. The caller never
  awaits work that has no bound (the root of 1231).
- **R2 Commit gate.** A transaction that can write a decision (the snapshot transaction on the `ignored` path, and
  the decision transaction) sends COMMIT only if a synchronous gate sees `now < D` and D has not fired. The gate is
  the operation's last step, with no await after it. Otherwise the operation throws and the transaction rolls back.
  Lock and statement timeouts are still refreshed to the remaining budget before each lock-taking statement, but the
  gate is what guarantees that no late decision commits (F-T-019-1201, F-T-019-1111).
- **R3 Commit wait.** Passing the gate re-arms the caller's timer to Dc; it never just clears it. COMMIT ok: the
  outcome is returned. COMMIT error, or Dc first: `JoinCheckError`, and the caller fails closed (§1, "uncertain
  commit").
- **R4 A late decision commit reconciles itself.** A COMMIT that lands after Dc stands. `allowed` or `ignored`: the
  row is done, the fail-closed removal was an availability cost only, and the fallback upsert is a no-op on a done
  row. `denied`: the row is pending/remove with its due `room_cleanup` row, and the upsert is a no-op. The fallback
  upsert never completes a row and never turns `remove` back into `check`. No outcome is reported for a late commit.
- **R5 Post-commit work is detached.** Work registered during the decision starts only after a successful COMMIT
  (on time or late) and never under a caller deadline. It owns its errors: `cleanRoom` postpones and alerts as in
  T-016; a thrown error is counted and leaves the committed `room_cleanup` row due for `retryRoomCleanup` (D-001). A
  rolled-back decision dispatches nothing. Removal (P3) never waits for P5, or for any lock that P5 takes (1231).
- **R6 Removal pass.** P3 starts at once from the target in memory (F-T-019-1208). Before every RPC it checks Dr.
  After Dr it issues no RPC, ignores the reply of the RPC in flight and returns "not done". A late RemoveParticipant
  is harmless (the identity-addressed race of §4.2). Only a successful list completes an item (§4.2, unchanged).
- **R7 Record writes may land late.** P4 writes are idempotent and monotone: they add or keep pending work, back
  off, set `alerted`, or complete after a successful list. Each statement is capped (lock and statement timeout at
  most `RECORD_STATEMENT_TIMEOUT_MS`, 2 s). The caller waits at most until Dw; the chain is not abandoned at Dw, and
  its remaining transactions run and commit. No deadline deletes, completes or settles a record (D-001).
- **R8 The claimer raises the alert.** The transaction whose claim statement (`UPDATE … SET alerted = true … WHERE
  NOT alerted … RETURNING`) returns a row calls `warnRoomCleanup()` right after that statement and before its
  COMMIT, whether or not the caller still waits. So a committed `alerted = true` implies the warning was raised
  (fixes 1232, and closes the crash window between commit and warning). If that COMMIT fails, `alerted` stays false
  and the next due attempt raises the alert again: a repeat after a failed commit is allowed, a silent loss is not.
  Overlapping claimers raise one warning per row-returning claim (F-T-019-1204 unchanged).
- **R9 Every schedule ends in a record.** After any ordering, the inbox row is done (allowed, ignored, or completed
  by a successful list) or pending (`check` or `remove`, retried by `retryInbox`), and a denied non-accepted call
  has its due `room_cleanup` row. Pending rows never age out.

### 10.3 Late completions in one place

| Late event | Committed? | Accounted for by |
|---|---|---|
| decision statement finishing after D | no: the gate throws, ROLLBACK | R2; the caller already failed closed |
| decision COMMIT after Dc | yes | R4; `change()` still dispatches P5 after COMMIT |
| RPC reply after Dr | effect at LiveKit only | R6; the next pass lists again |
| record write after Dw | yes | R7; the alert is raised by the claimer (R8) |
| detached cleanup, at any time | in its own transaction | R5; T-016 retry and alert |

### 10.4 Schedule test design

**Harness (no DB, `src/join-schedule.test.ts`).** Move the phase control into `rooms/join-phases.ts`, which takes
a `Clock` (`now()`, `after(ms, fn)` returning a cancel function); production passes `performance.now` and
`setTimeout`. The harness uses a fake clock and controllable promises (`Deferred`) for: gate reached, COMMIT result,
detached work, each RPC reply, claim statement, record COMMIT. An enumerator generates every permutation of a
family's events, drops those that break the family's causal constraints, fires the rest in order (a `setImmediate`
flush between events), and compares the observations (when and how the caller settled, COMMIT or ROLLBACK sent,
dispatch count, RPCs issued, warnings, fake record state) with an oracle written from R1–R9. Firing a timer that
was cancelled is a no-op event and must change nothing.

| Family | Events (constraints) | Expected (rules) |
|---|---|---|
| A decide and commit (#103) | G gate, D, C+ or C− COMMIT, Dc, X detached work settles or never (C and Dc after G; X after C+; D before G means no C, Dc or X); each for allowed, denied, ignored | D before G: reject at D, ROLLBACK at G, no dispatch (R2). G before D: D is a no-op (R1); settle at the first of C± or Dc (R3); C+ after Dc leaves the record of R4 and dispatches once; never waits for X (R5). G exactly at D counts as D first |
| B removal (#104) | rooms, participants and remove replies: ok, fail or hang; Dr at every position | settle by Dr; no RPC after Dr; a late reply is ignored; "not done" means postpone; only a successful list completes (R6) |
| C record chain (#104) | U upsert COMMIT, S claim returns a row or S0 none, K+ or K− claim COMMIT, Dw (U before S before K; Dw anywhere) | settle at the earlier of chain end and Dw; the chain always finishes; one warning iff S, raised at S (R8); `alerted` committed iff S and K+; S with K− then a due retry gives a second warning; S0 gives none |
| D overlap (#104) | claimers P1 and P2, each S or S0 and K±; P2's claim returns only after P1's K; each caller's Dw anywhere | P1 K+: P2 S0, one warning. P1 K−: P2 S, two warnings. Dw never changes the count |
| E composition | A outcome × B result × C result | 204 or 503 by path; response within D + Dc + Dr + Dw; never after X |

**DB acceptance tests (real Postgres).** Commit these first, verbatim, as failing tests (review protocol fix pass):
- **AT-1231a**, F-T-019-1231, `s1d-r3-astra-103.patch` (join-check.test.ts): a call lock taken during the denial's
  update must not hold the caller. **AT-1231b**, `s1d-r3-astra-104.patch` (join-removal.test.ts): the webhook
  answers and the participant is removed while `cleanRoom` waits on the call lock.
- **AT-1232**, F-T-019-1232, `s1d-r3-astra-104-alert.patch`: two 1.45 s updates outlast Dw; expect `alerted = true`
  and exactly one warning.
- **AT-1111**, the Opus probe `s1d-od-opus-probe.patch`: two lock waits inside the decision cannot commit past D (R2).
- **AT-late-commit** (new): a `DEFERRABLE INITIALLY DEFERRED` constraint trigger on `livekit_inbox` that sleeps 3 s
  delays COMMIT past Dc but below the statement timeout. Allowed: 503, row done, one `fail_closed` removal. Denied:
  503, row pending/remove, cleanup row due (R3, R4).
- **AT-removal-deadline** (new): `participants()` never resolves; the check settles within Dr + Dw, no `remove` is
  issued, and the item is pending/remove with one postpone (R6).

Every existing test stays (1201 twice, 1202, 1204, 1205, 1208, 1221, and the T-009 and T-016 regressions). Tests
that start P5 work or late writes await them in `afterEach` through a test-only `JoinControls.onDetached(promise)`.

### 10.5 What changes in the code (one implementation pass, on both PRs)

- **#103** `rooms/join-phases.ts` (new): `Clock`, and `decide(clock, budget, run)` with the gate and the re-arm to
  Dc (R1–R3). `within()` and `beforeDecisionCommit` go away.
- **#103** `delivery.ts` `change()`: an optional `{ detach(work: Promise<void>) }`. When given, required actions run
  after COMMIT as one detached chain and `change()` resolves at COMMIT; the default is unchanged for every other
  caller. The join check passes a sink that counts errors and reports to `onDetached` (R5).
- **#104** `removeParticipant`: a Dr check before each RPC and a race on the RPC in flight (R6), with
  `REMOVAL_PASS_BUDGET_MS = 5_000`.
- **#104** one `recordWrite(clock, chain)` for `finishRemoval` and `failClosed` (this also bounds today's unbounded
  `finishRemoval` writes): per-statement caps, the caller's race to Dw, and a chain that continues and reports to
  `onDetached` (R7).
- **#104** `postpone` takes `warn` and calls it right after a row-returning claim, inside the transaction (R8); its
  callers stop warning on its return value.
- Tests as in §10.4, the round-3 patches first. No `packages/shared`, config or dependency change.

**Open questions (none blocking).** R8 allows a second warning after a claim whose COMMIT failed; reviewers should
confirm this reading of §4.5 "once per item". T-016's `postponeCleanup` warns after COMMIT (a crash window there);
aligning it is outside T-019 (backlog).
