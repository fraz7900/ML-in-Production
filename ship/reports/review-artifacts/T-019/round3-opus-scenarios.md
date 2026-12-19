# T-019 round 3 (D-023 delta) Opus second review: design traces

Delta 6f4df5e..54c0e86, `projects/yaarian/services/backend/docs/join-check.md` only (`git diff --name-status`; `git diff --check` clean).
Code references are to `origin/agent/T-016-yaarian-delivery-2` (head 1e514a6 at review time), read only.
These are design traces. No stack was started and no code was run.

## s-201: startup rule (status check for F-T-019-201 / F-T-019-6)

Design text: §1 lines 17-26, §4.5 line 170, §5 lines 189-190.

Environment resolution in T-016:
- `src/config.ts` `readConfig`: `DEPLOY_ENV` is `z.enum(["development","test","staging","production"])`.
  `"Production"`, `"prod"` and `""` fail the parse, so the process never starts.
- `src/index.ts`: the executable throws `DeployEnvRequired` when `DEPLOY_ENV` is undefined, even if `NODE_ENV=test`
  (comment: "NODE_ENV=test must not select the test configuration"). The alternative name `NODE_ENV` therefore cannot
  put a deployed process into `test`.
- The rule is written as a deny list ("any deployment environment other than `development` and `test`"), so a future
  enum value is covered by default.

Flags: the rule says the process starts only with `=true` and that "an absent value counts as disabled". For staging
and production, any other value (`""`, `TRUE`, `1`, `false`) is refused if `true` is compared exactly. A lenient
parser can only turn more values into "enabled" (for example, zod `z.coerce.boolean("false") === true`). Validation and
binding read the same parsed value, and routes wait for the bound listener, so a lenient parser still cannot leave
the listener disabled while the call routes are served. Test-matrix gap: F-T-019-304.

Route order: `src/app.ts` `buildApp` registers all routes synchronously, and `startServer` listens afterwards.
`index.ts` sends any rejection from `startServer` to `startup_failed` and `exit(1)`. Binding the webhook listener and
scheduling the sweep in `onReady` (where T-016 already runs `migrate` and `redis.ping`) makes `ready()` fail on a bind
error, before the main port accepts any request. So "routes served only after the listener is bound, and a bind
failure aborts startup" can be built on the existing bootstrap, and T-019.1g tests it with an occupied port.

Residual: the rule checks only the backend side. See s-301.

## s-301: LiveKit never delivers webhooks; nothing alerts (new MINOR F-T-019-301)

Setup: production, `LIVEKIT_WEBHOOK_ENABLED=true`, `LIVEKIT_SWEEP_ENABLED=true`, `LIVEKIT_ROOM_SCOPE=exclusive`, so the
startup rule passes. The production LiveKit is missing `webhook.urls` for the backend, or signs with a different key.
Then:
1. Every join produces either no request or a 401 (§1: "Failure: 401, no effects"). §1 line 53 allows only aggregate
   counts. No alert is specified for 401s or for a silent webhook.
2. After A blocks, B's still-valid token rejoins a late room (the §6 T2b staging) and leaves within 15 s. No
   `participant_joined` is checked and the sweep never sees B. This is the same counterexample as F-T-019-6's test field.

PROJECT.md D-004 accepts the gap while "the webhook [is not] reachable". The gap here is not the unbounded window
itself but that it stays silent with no end. Fix: add a fixed-code alert (for example `livekit_webhook_silent`) that
fires when the sweep sees an in-scope participant SID with no verified `participant_joined` within one interval, or
when the verified-event rate is zero while rooms exist. Also alert on a run of 401s.

## s-302: block during a pending stale-room repair (new MINOR F-T-019-302)

Text: §3 repair step 2 (lines 108-112): "Only if the probed SID equals the recorded stale SID does it close the room
... If R now has another SID, it deletes nothing, drops the row and re-evaluates that room as a fresh `room_started`.
... never to the name alone." §4.3 (lines 145-147): `queueRoomCleanup` inserts the row, or on conflict updates
`retry_at`, keeping the other columns. Nothing clears `stale_sid`.

Trace:
1. Call C is accepted. A late forward recreates R as S1, and §2 or the sweep starts a stale repair. The `room_cleanup`
   row now has `stale_sid = S1` and the cleanup is backed off (the LiveKit admin RPC fails once).
2. A blocks B. `finishCall` calls `queueRoomCleanup`, which keeps the same row with `stale_sid = S1`. The call is now
   blocked.
3. Before the retry, S1 empty-closes and a second late duplicate forward recreates R as S2 (the F-T-016-104 shape).
4. `cleanRoom` probes R and gets S2 ≠ S1. Read literally, §3 step 2 deletes nothing and drops the blocked call's
   cleanup row while R still exists. The design does not say whether the re-evaluation runs in the same transaction
   or what `stale_sid` the new row gets.
5. If the re-evaluation runs asynchronously and the process restarts, the blocked call has no cleanup record until
   the sweep finds S2. If an implementer also applies the SID gate to a null `stale_sid`, the row is dropped and
   recreated on every pass. The room is never deleted, and `room_cleanup_stuck` never fires because `attempts`
   restarts with each new row.

Effect: the §2 join check still denies and removes B (an independent path), and the sweep re-queues the room. That
bounds safety while webhooks and the control plane are up, so this is MINOR. As written, though, the text conflicts
with D-004 ("deletes the rooms of ended or blocked calls") and with "records are kept until reconciled" (D-001).
Fix: apply the SID gate only while the call is still accepted, and close any R for a non-accepted call (the T-016
path). `finishCall` and `expireCall` clear `stale_sid`. Re-evaluate in the same transaction. Limit the "never to the
name alone" sentence to the live repair.

## s-303: token-route probe settle stores no SID (new MINOR F-T-019-303)

Text: §3 lines 93-96 say that `settleRoomProvisioning` stores "an optional SID; a caller that passes no SID leaves
`room_sid` null, which reads as stale and is repaired". §7 row 1b (calls) and row 1e (rooms: "repair in `cleanRoom`
and token route") do not say who makes the token route pass the SID.

T-016 code: `rooms/routes.ts:58-62`. When a pending provisioning row exists and `probe` shows its nonce, the token route
calls `settleRoomProvisioning(db, deliver, services, fresh, pending, true)`. This happens only when
`room_provisioned_once` is true, which includes every repair. `settleRoomProvisioning` (`calls/routes.ts:121-139`)
deletes the pending row, so the later settle from `sendRoomProvisioning` returns early and never writes the SID.

Trace: §3 step 3 clears the generation and sets `room_retry_at` to now. Within 1 s, the maintenance
`reconcileAcceptedCalls` calls `prepareRoom`, which reserves a `repair` and sends CreateRoom. Both clients, which were
just disconnected, call the token route at the same moment. When the token route wins the settle (CreateRoom has
landed but `sendRoomProvisioning` has not committed), `room_sid` stays null. §2 4(b) then denies every join (probed
SID ≠ null) and step 5 starts a new stale repair, which drops both parties again. The same thing happens on every
ambiguous CreateRoom reply, because a probe settle is then the only path that can settle. This availability loop
undercuts §3's claim that "a live call cannot lock itself out". It is not a safety breach, because joins are denied.
Fix: name in 1e that the token route passes the probed SID. Add a positive control: an eligible join stays on a call
whose generation was settled by the token route, and a concurrent repair (token route against `prepareRoom`) converges
in one generation.

## s-304: startup test matrix (new MINOR F-T-019-304)

§1 lines 24-26 test each flag as absent, `false` or `true`, "only both `true` with `exclusive` starts". The matrix leaves
out empty, mixed-case and non-canonical values (`""`, `TRUE`, `1`, `yes`). It is also unclear whether the scope
(absent, `own_calls`, `Exclusive`) varies in the matrix. Fix: require a strict `z.enum(["true","false"])`-style parser
(and an exact `exclusive`), and add those values to the matrix in both environments.

## Slice check (F-T-019-112, F-T-019-202)

All ten rows are estimated at most 400 lines. 1b only changes `calls/routes.ts`: settle at :121, `sendRoomProvisioning`
at :141, `prepareRoom` at :156, the accept fence at :336. `reserveProvisioning` (`rooms/media.ts:124`), the `probe` and
`open` return values (`rooms/media.ts:63,78`) and `sendFenced` move to 1a. The optional settle parameter keeps
`rooms/routes.ts:61` compiling unchanged, so 1b stays calls-only. Migrations live in `services/backend/migrations/`,
which is not a critical area. 1g is config, bootstrap and infra, so not critical. The doc is 353 lines, against the
brief's "at most about 350" (a nit).
