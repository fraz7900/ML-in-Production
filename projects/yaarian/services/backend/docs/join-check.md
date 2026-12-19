# T-019 Phase 1 · Checking LiveKit joins

Design only (D-009, 2026-12-18). D-004 and PROJECT.md govern media termination
(TB2–TB5). D-001 and T-016 fix 1 supersede the expiry-based cleanup still visible
in the T-016 snapshot reviewed here (`d770d04`). Implement against the merged fix.

This is a **post-join** check. Some media can flow before removal. On self-hosted
LiveKit, expiry gates initial admission only (v1.14.1 admitted a join about 59 s
past signed expiry). Connected clients receive refreshed credentials and removal
does not revoke them. Keep issuance at 1–60 s. During webhook or control-plane
outages there is **no hard bound** on joins, rejoins or continuing audio. The
ending or blocking app always stops its own mic and leaves immediately.

## 1. Internal webhook intake

- Dedicated Fastify listener, `POST /internal/livekit`, accessible only from the
  LiveKit service on private ingress with TLS outside local tests/dev. Exclude
  from public routing, user session middleware and shared contracts. Use a
  dedicated LiveKit deployment per backend environment and database.
- Accept only `application/webhook+json` with UTF-8, no content encoding.
  Cap at 64 KiB including chunked bodies (413, unsupported format 415).
  Use a scoped buffer parser, reject invalid UTF-8 and require byte-for-byte
  round trip to the string. No prior JSON parsing, trimming or reserialization.
- Require one nonempty Authorization header and pass the exact token to
  `new WebhookReceiver(LIVEKIT_API_KEY, LIVEKIT_API_SECRET).receive(raw, auth, false, 5)`.
  In `livekit-server-sdk` 2.20.2, `src/WebhookReceiver.ts` and `AccessToken.ts`
  verify JWT signature, issuer and required expiry (here 5 s clock tolerance),
  compare the signed SHA-256 digest to the body and only then decode the event.
  Never use skipAuth. Reject missing/failed verification with 401 and no effects.
  Verify actual header and MIME on v1.14.1 in §5 (the SDK exports an unused
  `Authorize` spelling while receive documents `Authorization`).
- The protobuf decoder ignores unknown fields. Project only the fields needed
  below. Require a bounded nonempty event id (≤128 bytes), event type and
  `createdAt` (int64 epoch seconds). Reject malformed input with 400 and events
  outside [now − 300 s, now + 5 s] with 401. Alert on stale delivery and run
  recovery inventory (§3) independently of rejected payloads. For handled types
  require a concrete room name and for joins a concrete identity. Missing
  targets cannot safely address an RPC. Return 400 and flag for inventory.
  Acknowledge other verified types with 204.
- Use a Postgres inbox keyed by event id. Insert on conflict do nothing,
  serialize processing by row lock and commit the decision with any required
  work. Store only opaque targets, SIDs, work kind and retry state alongside
  the id and timestamps. Drop target fields at completion. Return 204 only
  after that commit or a durable handoff. Duplicates resume pending work or
  acknowledge completed work without repeating the decision. Distinct event
  ids always get separate checks, even for the same identity. Keep completed
  ids through the entire replay window plus skew. Never age out pending work.
  A crash before commit leaves the intake pending if already persisted.
- Bound DB acquisition, locks and statements. On **any** check error, including
  unavailable DB or uncertain commit, immediately attempt targeted removal
  using verified room and identity through an independent LiveKit client.
  Persist removal if possible. Return 503 on uncertain durability and alert.
  For room starts without DB access return 503 and reconcile on recovery.
  Never infer call termination from a DB error. If both systems fail, no local
  durable write can be promised. Do not depend on webhook redelivery.
- Empty responses, fixed error codes and aggregate counts only. Disable request
  and exception dumps throughout (including proxy, test and SDK logs). Never
  log IP, URL/query, headers, tokens including access_token, body, metadata,
  identities, names, event ids, relationship state or raw provider errors.

## 2. Decision for participant_joined

1. Treat `event.room.name` as the exact `CallId` (`calls.id`). Map
   `event.participant.identity` by **both** call_id and identity in
   `call_participants`. This is the stable opaque cp identity minted by
   `rooms/routes.ts`. Never identify by handle, SID or metadata. Missing or
   foreign mapping, invalid id or account outside caller/callee means remove.
   Still check room disposition independently (§3).
2. In the same transaction use `lockCall` (ordered account locks then call row),
   `expireCall` with fresh DB time and a final `dbNow < callDeadline` check.
   Expire and queue cleanup if the deadline crossed. Require accepted state,
   room_provisioned_once, room_ready_at set, no pending provisioning or cleanup
   and positive evidence of the current room generation.
3. Specifically, retain the successful provisioning nonce on the call when
   settling accept/repair and clear it on reservation. Today the pending nonce
   disappears on settlement. A historical ready flag plus room name cannot
   distinguish an auto-created replacement. Extend the existing probe
   (`listRooms([id])`, exact name) to return SID too. Require current metadata
   equal to the retained nonce and current SID equal to the event room SID.
   Obtain the bounded probe before locks and compare under lock. Reject absent,
   ambiguous or stale evidence. Drain or reprovision legacy calls lacking proof
   before rollout. Never adopt a nonce from an event. Test SID availability.
4. As for minting, use `warmUp` and `relationship` on that friendship and both
   accounts. Require `roomTokenEligibility({ ...relationshipFacts,
   requesterIsParticipant: isMappedParty, callState: fresh.state }).eligible`.
   Both active (neither suspended nor banned), both declared adult, current
   friendship between these two, warmed up, both consents, neither direction
   blocked. Quiet hours and receive-calls settings apply at ring time.
5. Only a complete pass permits staying. Every failure queues removal (§3).
   A bad participant alone must not destroy a legitimate call. On block or
   end also queue room cleanup even when mapping fails. Serialize with block
   and end so a later transition still commits its own cleanup. Expose no
   consent or rejection reason to peers.

The SDK event union includes participant_joined, participant_left and
participant_connection_aborted, with no dedicated reconnect event. It does
not specify server emission. **Hypotheses for §5** — a full rejoin produces
another participant_joined, a signal resume or ICE restart may produce none.
Check every delivered join. Never wait for one to act on block/end.

## 3. Removal, deletion and reconciliation

Use `RoomServiceClient` (`src/RoomServiceClient.ts`) with T-016 bounded RPCs,
failover disabled and redirects refused. Keep destructive RPCs out of account
transactions. Run work promptly after commit and drain pending rows on startup
and maintenance. A lost response may repeat an RPC.

- For a denied join persist the target in the inbox until
  `removeParticipant(room, identity)` succeeds and a fresh participant list
  confirms absence, or the room is confirmed absent. Attempt immediately even
  for identities missing from call_participants. On retry compare participant
  SID with the original if available. If replaced, check the replacement
  afresh before acting. The SDK addresses by identity, so a replacement can
  still race removal. Err toward disconnect and require fresh authorization.
- For ended/blocked calls use `finishCall` for a still-active blocked call,
  otherwise requeue `queueRoomCleanup` even after earlier confirmed absence.
  The existing end/block path must do this without webhooks. On `room_started`
  lock and expire as above. Leave a live accepted call alone, including a
  CreateRoom still settling. For every other room queue deletion. Treat a
  ringing call specially — fence acceptance/provisioning while its unexpected
  room cleanup is pending, recheck state under the call lock before deletion.
- For a known call use T-016's unique `room_cleanup(call_id)` and
  `retryRoomCleanup`. Preserve any `room_provisioning` evidence. Commit proof
  of arrival (matching nonce) before destroying it. Only proven first-hop
  pre-send failure or positive reconciliation resolves an uncertain create.
  Close removes mapped parties, deletes by room name and probes for absence.
  A 404 alone, timeout, redirect, mismatched nonce or empty probe with a
  possible in-flight create cannot settle the pair of records. Finish cleanup
  only with confirmed absence **and** no possible outstanding backend create.
  Late duplicate starts or joins reopen cleanup.
- A genuinely missing call cannot satisfy migration 004's cleanup foreign key.
  Use a pending inbox row as an orphan cleanup record with the same close,
  probe, backoff and alert rules. Recheck no call before delete, transfer to
  normal handling if one appears. Never fabricate a call. This requires sole
  ownership of the LiveKit instance. Never run against another suite's rooms.
- Retry uncertain work with T-016's increasing delay capped at 30 s. Raise
  fixed `room_cleanup_stuck` at the configured attempts or age threshold
  (defaults 5 attempts or 60 s), preserving attempts and alert state across
  restart. Delays schedule work only. No timer, token expiry or alert clears it.
- At startup and after outages, also reconcile LiveKit inventory against DB
  state. Use bounded batches of listed rooms and participants as fresh checks
  under the same rules to catch missed events. Repeat via maintenance to catch
  silent loss. Failed enumeration is unknown, never evidence of absence.
- Operator runbook for the backend README — list pending cleanup, provisioning
  and inbox rows in a restricted DB session, inspect attempts and latest probe,
  restore callback/key, DB and admin connectivity, then re-drive reconciliation.
  Compare current room metadata with reservations privately. For legacy or
  ambiguous creates, isolate and drain senders and intermediary queues, obtain
  positive proof no forward remains, then use T-016 operator reconciliation,
  delete and confirm absence. Without proof retain and escalate. Verify no
  pending rows for resolved targets and a clean inventory before closing.

## 4. Local Compose proposal

Today v1.14.1 runs bridged under --dev with loopback port publishing. Its
127.0.0.1 is container-local. A host gateway cannot reach a host listener bound
only to loopback. For Linux dev/CI propose host networking for LiveKit only,
omit its ports mapping, replace the wildcard bind with 127.0.0.1 and restrict
RTC to loopback too. Keep Postgres and Redis unchanged. Run the separate
backend listener on 127.0.0.1:3001. Supply inline Compose config to LiveKit
(candidate --config-body YAML alongside the existing dev key mapping) —

```yaml
webhook:
  api_key: devkey
  urls:
    - http://127.0.0.1:3001/internal/livekit
```

Use the same existing development-only key/secret pair in the receiver.
Keep local signaling on ws://127.0.0.1:7880. Never use dev credentials outside
dev/test. Flag support, YAML shape, loopback ICE and binding of **all** TCP/UDP
sockets are assumptions. Before enabling, verify in isolation with socket
inspection, a non-loopback negative connectivity check, real signed delivery
and two-way media. Reject wildcard listeners. If host mode cannot constrain
RTC, keep bridging and run the receiver inside LiveKit's network namespace
with a private connection to the backend. No public callback port.
Coordinate any shared restart with the operator via the orchestrator.

## 5. Measurement and acceptance (T-019.2, no results yet)

Write failing tests first with locked @livekit/rtc-node 1.2.4, two synthetic
accounts A and B, a fresh accepted call per trial, dedicated DB, Redis prefix
and isolated LiveKit. Verify a positive eligible join stays and inventory
does not mask a missing webhook. Observe the verified handler and distinguish
which path removed each participant. Use one harness monotonic clock for
request send, admission, webhook receipt, decision, RPC, disconnect, confirmed
absence and received frame times. Use wall time only to check JWT validity.
Poll independently every 100 ms. Record deltas and counts only.

1. **First connection.** Mint before end and separately before block. Wait
   for committed termination and completed initial cleanup. Connect B for the
   first time with the still-unexpired token. Require actual admission and
   join delivery, then disconnect and confirmed absence within 5 s of admission.
   Use connect start as a conservative origin if removal beats the connected
   callback. If auto-creation is refused, report refusal separately and stage
   a late room creation so an admitted join is exercised. Also isolate the
   participant path with room-start cleanup held in a controlled test.
2. **Reconnect.** Establish B, interrupt transport, block from A, then let B
   rejoin using existing credentials. Repeat for explicit full rejoin and
   transient signal resume with media intact where possible. Correlate SDK
   reconnect events, SID continuity and new verified joins in memory. Require
   removal and absence within 5 s of readmission (or reconnect attempt if
   earlier evidence is unavailable). Test resume first without block to
   identify emission. If cleanup prevents resume, report prevention separately.
   Report every path missing participant_joined to the orchestrator, including
   how cleanup performed. Never count a refused attempt as timed removal.
3. **Connected audio.** B publishes continuous synthetic tone frames, A
   consumes decoded frames in memory. Verify sustained non-silent reception
   before A sends block at t0. Keep both test clients connected deliberately
   and the source running. Require last non-silent frame at A by t0 + 5 s,
   then at least 2 s of observed silence or disconnection and confirmed room
   absence. Include buffered playback in the observation. No recording.
4. **Control plane unreachable.** Cut only backend admin RPCs with a test
   transport fault. Preserve webhook, signaling and media. Block during tone
   flow and attempt a denied join in a separate trial. Confirm committed
   safety state even on 503, continued presence, retained work across backend
   restart and room_cleanup_stuck at a low test attempt threshold. Restore
   RPCs, require removal, silence and reconciled records within one scheduled
   retry plus 5 s on the isolated stack. Report recovery latency separately.
   Also suppress webhooks alone and verify inventory recovery.

Run at least three trials per path. Gate each healthy trial, report maxima
in ms, sample counts, versions, start/end definitions, missing events and
outage observations in services/backend/README.md and the T-019 worker report.
A missing observation is inconclusive and cannot pass a timing assertion.
These local targets are proposed test thresholds, never production bounds.

## 6. Open risks and implementation slices

- Confirm §4 configuration and §5 event delivery, ordering, retry horizon,
  SID/metadata availability, auto-creation and resume behavior on the pinned
  server. Exercise delayed, duplicated and lost events, DB failure, simultaneous
  repair/end and restart. Measure inventory load and false disconnects.
  Escalate uncovered reconnect paths. Revisit self-hosting versus LiveKit
  Cloud revocation before beta with the measured numbers (D-004).
- **T-019.1** after T-016 fix merge. Estimate 350–400 changed lines for
  intake, durable decisions, removal and tests, plus 250–350 for generation
  proof, reconciliation, Compose and regression tests. Plan a stack within
  this slice, separating call provisioning from rooms work for review.
  Keep the listener disabled until enforcement and isolation tests pass.
- **T-019.2** about 350–400 lines including the real-media harness, assertions
  and README. Split if needed to stay near 400 per PR including tests.
  Retain T-009/T-016 regressions and run typecheck, lint, test:m1 with real
  services, repo gate and required CI. Fresh Astra and Opus reviews. No new
  dependencies, shared changes or shared-stack resets.
