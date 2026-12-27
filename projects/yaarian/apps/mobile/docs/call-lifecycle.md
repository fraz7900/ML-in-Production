# T-015 Phase 1 mobile call lifecycle

## Base and sequencing

The design targets main at `a1e7c31`. T-010's `SignedInApp` owns navigation and the event socket, and `ChatScreen`
opens from a server-listed friendship. T-018's sync design and T-023's shipped session scope put the pinned
`ApiClient`, `EventBus` and session-owned objects under `AppRoot` and `ScopeOwner`. The shipped tree still parks
the consent toggle and settings UI. The call button reads existing consent for the current friendship and requires
confirmed mutual eligibility. The backend remains the authority for starting, accepting and joining.

Open PR #70 adds shared settings types `CallSettingsUpdate` and `CallSettingsState`. Open PR #76, stacked on #70,
changes mobile `src/api/client.ts` to parse settings replies with `CallSettingsState`. Open PR #71 is the backend
consent revision slice being reworked under D-106. All three are off main at this base. T-015 is independent of
them. All changes stay under `apps/mobile/`, using the existing dependencies and shared contracts. Call paths,
schemas and methods live in a separate adapter. A generic request seam for the pinned transport, including
optional cancellation, stays outside the imports and settings methods touched by #76.

D-112 moves T-014 Contract A and backend A into M1 ahead of T-015 callee media. Under D-106 and D-112, sequence
#70, #76, #80 (T-028 slice 1c), then T-014 Contract A and T-014 backend A. Draft PR #77 is the marker design.
T-015's controller, caller media, safety surfaces and tests can be built independently of that rollout.
T-014's CallSettings conditional-write work stays in its existing scope.

Expected Phase 2 files, grouped by implementation slice, relative to `apps/mobile/`:

1. `src/calls/CallController.ts`, `src/calls/callApi.ts`, the transport seam in `src/api/client.ts`, and tests in
   `__tests__/callController.test.ts`, `__tests__/callApi.test.ts` and `test-support/callFakes.ts`. Reuse
   `src/config.ts` for deployment policy.
2. `src/calls/liveKitMedia.ts`, `src/calls/audioQueue.ts`, `src/calls/liveKitSignaling.ts`, native initialization
   in `index.ts`, and app-local Android and iOS capture and audio completion bridges under `apps/mobile/` if the
   installed native entry points lack the required fences. Adapter coverage goes in `__tests__/liveKitMedia.test.ts`
   and `__tests__/liveKitSignaling.test.ts`, with native race cases on both platforms.
3. `App.tsx`, `src/sync/sessionScope.ts`, `src/SignedInApp.tsx`, `src/screens/ChatScreen.tsx`,
   `src/screens/ProfileScreen.tsx`, `src/screens/CallOverlay.tsx` and `src/ui/ReportPanel.tsx`, covered by
   `__tests__/callSession.test.ts` and `__tests__/callSurface.test.ts`. Keep the overlay at the signed-in root.

## Controller ownership and state

One plain TypeScript `CallController` per signed-in session is owned by the session scope and uses its pinned
transport and bus. React subscribes to display-safe snapshots and sends intents tied to the displayed `gen`
and `callId`, including null IDs. The slot retains role, ordered participants, friendship, authoritative state,
acceptance evidence, deadlines and media handles. Media handles and credentials stay outside the UI snapshot.

| State | Entry and authority | Transitions |
| --- | --- | --- |
| `idle` | No live slot. | Start from a confirmed eligible friendship → `outgoingStarting`. Valid incoming ring → `incomingRinging`. |
| `outgoingStarting` | Reserve peer and friendship and stamp a 10 s start deadline before the create POST. | Timely matching reply binds the ID and server deadline. Terminal evidence → teardown. Accepted creation reply or buffered acceptance for that ID → `joining` when authoritative. Buffer overflow → `outgoingRinging` for an immediate GET before any join. Otherwise ring or expire. |
| `outgoingRinging` | Bound server ID and originating caller ownership. | Matching server acceptance → `joining`. Deadline, terminal evidence or local termination → teardown. |
| `incomingRinging` | Valid ring addressed to this account with a live deadline. | Accept when the rollout gate is enabled → `accepting`. Accepted hint or read without local intent → `ended(answeredElsewhere)`. Deadline, terminal evidence or local termination → teardown. |
| `accepting` | Record local intent before sending accept. Keep the original ring deadline. | Matching current proof of callee ownership and acceptance → `joining`. An accepted action reply or a fresh accepted GET after conflict or ambiguous failure, without proof → `ended(answeredElsewhere)`. Only a `conflict` or `ring_expired` 409, a 5xx, a timeout or a transport failure keeps the intent live and requires a fresh GET; an eligibility 409 (`no_mutual_consent`, `receiving_off`, `quiet_hours`, `not_warmed_up`, `blocked`, `suspended`, `not_friends`, `not_adult`) tears down with that reason (F-T-015-301). A bare accepted hint prompts reconciliation. Mismatch, other definitive failure, deadline or terminal evidence → teardown with its actual reason. |
| `joining` | Require ownership and server acceptance. Prepare signaling and audio, fetch token with bounded provisioning retries and connect with capture disabled. | Successful current room connection and transfer of room and audio ownership → `active`. Failure, disconnect, terminal evidence or local termination → teardown. |
| `active` | Connected room, proven acceptance and a current capture lease. UI can show connecting while publication is pending. | Current audio operations update the snapshot. Activation failure, disconnect, terminal evidence or local termination → teardown. |
| `ending` | Invalidate ownership and detach media synchronously. | In the same action → `ended(reason)`. Remote cleanup may still be in flight. |
| `ended(reason)` | No live slot. Expiry releases the overlay immediately. | Dismiss → `idle`. A fresh eligible call can first dismiss the terminal snapshot. Session destruction clears it. |

## Acceptance and ownership

Use three separate predicates. An accepted state, even from authenticated REST, is not evidence of callee
session ownership.

| Predicate | Evidence and scope |
| --- | --- |
| Originating caller owns the call | The authenticated create POST issued by this controller returned the same ID, ordered caller and callee, and friendship as the attempted call. Bind the ID only from that reply. An event or GET cannot claim an ID on its own. For cleanup, retain this correlation for the retired attempt. |
| Accepting callee owns the call | A matched authenticated accepted REST projection confirms `acceptedByThisSession === true` for this session and call, and this controller issued the original accept intent. Require ID, ordered participants and friendship. A late positive projection can prove ownership for cleanup of an abandoned intent only. |
| Server acceptance observed | Valid accepted create/accept response, matching `call.accepted`, or authoritative matching GET after the ID is bound. Only a current originating caller may use observed acceptance alone in combination with its caller ownership. A callee additionally needs its positive session proof. |

Under D-112, the build's callee Accept capability defaults off. Rings and Decline remain available. The controller
refuses Accept intents before dispatch, even through stale or bypassed UI. Switch the gate on per deployment
only after the build uses T-014 Contract A's strict REST parser and T-014 backend A has rolled out. During
coexistence, have the pinned call adapter send `Call-View: 2` on EVERY call REST request (create, accept and
other action POSTs, the 2 s poll, the socket-open and foreground refresh GETs, the corrective GET for a retired
decline, the recovery GET after an accept conflict, and the token POST) to request the marked REST view
(PR #77; F-T-015-302). An unmarked read can end the winning session as `answeredElsewhere`, so no call path may
omit it. Before enabling Accept, verify the header and strict parsing on accept and on every read path
against the deployed backend, including `acceptedByThisSession` for the winning and losing callee sessions.
Do not infer deployment support from a socket hint. A call itself still needs a positive marker and the
original local intent to join. A matching accept success on main can be identical for the winning session
and a concurrent loser. With absent, false or unusable ownership evidence, an observed inbound acceptance
resolves to `ended(answeredElsewhere)` as
specified by the state table, with zero token, room, permission or capture calls. It grants no cleanup authority.
A positive marker can resolve a lost reply within the original intent, generation and deadline. It never
resurrects a retired slot.

For the caller, an authoritative accepted GET matching its bound outgoing call is equivalent to receipt of the
server event for media authorization (F-T-014-101). The controller enters `active` only after the owned room
is connected and before initiating permission or capture work. Terminal evidence and local deadlines win over
acceptance. Native capture requires the active lease described below.

## Generations, teardown and compensation

Every state transition increments `gen`, including ID binding and entering `ending`, `ended` and `idle`.
Every async operation, timer and callback captures the session identity and generation, slot `gen`, `callId`
and relevant handles at launch. The pending create captures a null ID plus the attempted ordered participants
and friendship. Guard before send, after each await and at every callback. Stale UI intents fail even if both
IDs are null. Mute, route and speaking updates leave the lifecycle state unchanged.

On Close, Decline, Cancel, Block, leave, expiry, terminal signaling or destruction, bump `gen` synchronously,
revoke the capture lease, detach the room and listeners, clear `connected`, cancel timers, abort reads and
stop all known owned local tracks before initiating room disconnect. If disconnect throws or rejects, make an
explicit second stop on the captured tracks. Unpublish by captured track identity. Keep detached resources
available for compensation until pending operations settle. Release the live slot without waiting for
network or native cleanup. Remote actions may start only after local teardown has begun.
An accept 409 with code `conflict` or `ring_expired` alone does not trigger teardown or cancel the guarded recovery
read while the original intent and deadline are live. A 409 with an eligibility code is a definitive refusal of a
still-ringing call: it tears down with its real reason and sends no `decline` (F-T-015-301).

Hang-up uses the current authoritative server state and ownership. A proven owner sends `end` for an accepted
call, including during joining. A ringing caller sends `cancel`. A ringing callee sends `decline`. After a
conflict on a retired slot, a single fresh GET can correct a ringing cancel or decline to `end` only with
positive ownership proof for that exact retired call. A local failure teardown of an accepted call (token
exhaustion, connect failure, permission denial, disconnect) sends one deduplicated `end` for a proven owner, so the
peer is not left alone in an accepted call (F-T-015-303); a failure of a ringing call sends nothing. An accepted hint or state alone never permits a callee
to end a winner's call. A busy decline belongs to a separate ring and gets no correction. Deduplicate
compensating `end` per retired call. A never-bound create cannot send a call action until its matching reply
identifies the call. A timed-out create without an ID cannot be recovered from the current contract.

| Late completion | Compensation for the retired operation |
| --- | --- |
| Create POST | For a matching reply to the original POST, cancel a still-ringing call or end an accepted call owned by that create. Terminal or mismatched replies and transport failures supply no action. |
| Accept POST | Ignore a late duplicate for an intent already consumed by a positive GET, even after `gen` changes. Only an abandoned intent permits one best-effort `end` for an accepted response proving the retired session's ownership of the original accept. A matching replay without proof, terminal reply, or mismatched reply sends nothing. |
| Reconcile GET or terminal action | Discard ordinary late results. A deliberate post-conflict read for a retired action can only clean the original ID under the ownership rules above, with no state publication. |
| Token response or retry timer | Drop credentials, cancel further attempts and admit no SDK entry. |
| Room connect or callback | Stop tracks and disconnect the captured room if it is retired and gained resources. Ignore queued callbacks from a listener whose room was transferred to active. Compensate a late connect to a detached room with another disconnect. |
| Permission, acquisition, publication, mute or unmute | A late permission result cannot initiate acquisition. Stop any newly available or re-enabled track and unpublish from the old room by its identity, including partial rejection. |
| Audio start, route or stop | Drop stale route results and skip stale queued commands. An obsolete start that acquired a lease completes native stop before the queue advances. Stop runs only for its exact lease. |
| Block or report | Drop stale results for call state, navigation and notices. Never act on another call. |

## Safety surfaces and session close

Route every reachable Block control through the same session-owned controller before the REST request,
including call overlay, chat and profile. Reuse `SafetyPanel` for report and Block. It receives a single Block
action instead of making a separate request through `onBlockStart`. A same-peer Block tears down even during
`outgoingStarting`, before REST entry. A different-peer Block leaves the call alone. Hold Block pending or let
it fail without restoring capture or the overlay. A failure notice is scoped to the initiating view and peer.
Offer report and Block in every visible call state, including report with the pending peer and no call ID
during start. Matching `block.applied` alone tears down and requires no `call.ended`.

On sign-out, scope `finish()` destroys the controller synchronously at drain entry, before other resources
finish draining. Our server's 401 to any authenticated request of the same session closes the scope before the caller
has the reply, even if that request belongs to call A and call B is now active. The client reads the body first, for at
most 10 seconds; any other 401 fails that request like a lost connection and closes nothing (`client-sync.md`
section 6). An older session's 401 cannot close its
replacement. On destruction, revoke permission to dispatch all call REST, including corrective reads and
compensation. Check that the original scope is still open at the actual dispatch boundary. Pinning the
credential prevents account swaps and does not authorize a send after close. Already dispatched work may
settle and clean up local handles only. Existing scope drains for other resources stay independent.

## Deadlines and event precedence

The provisional outgoing start deadline is 10 seconds from the start intent. Check it at timer, foreground
and completion, including when the timer is delayed. At equality expire before inspecting any server deadline
for binding. Keep the stale create reply available for authorized remote compensation. Once a timely reply
binds the ID, use the absolute `ringExpiresAt` for outgoing/incoming ringing and accepting. At equality expire
locally before applying acceptance, even in an event or REST handler that runs before its timer. Arm timers
with the captured generation when entering each state. Inspect them again on foreground.

Validate rings against recipient, peer, friendship and deadline using the existing strict socket parser.
Deduplicate current, retired and declined ring IDs through the ring window. A distinct valid incoming ring
while busy gets one decline by its own ID, with no slot transition. Other `call.*` events have ID only, so
match them against a validated slot which fixes the peer. A block carries the peer only and can tear down
pending start before an ID exists.

During create, buffer a bounded set of early call events for that attempt. Buffer overflow sets a flag
requiring a fresh GET after ID binding and before joining. Coalesce duplicate events. On a timely matching
reply, apply a terminal reply or buffered matching terminal event first, then check the bound server ring
deadline, then consider acceptance. Only exact-ID evidence applies. Without overflow, an accepted creation
reply can supply acceptance directly and an early matching accepted event can advance a still-live outgoing
slot. With overflow, retain observed acceptance for hang-up authority, verify by GET and use the normal
deadline checks before joining. A stale ringing reply never downgrades known acceptance. An expired attempt
never consumes its buffer. Terminal accepted-call signaling after join still tears down the current media.

## Reconciliation ordering

On each socket open and on foreground, refresh every known live ID, including during joining and active.
Also poll while `outgoingRinging` and `accepting`, even on an open foreground socket. A full delivery queue
can drop an acceptance event without closing the socket. Schedule the first poll two seconds after state
entry, and the next two seconds after each settled read, including transient failure. Coalesce timer, socket
and foreground triggers with one read per generation in flight. Requests use a bounded timeout (up to five
seconds, capped by the remaining state deadline, which the deadline teardown enforces by aborting and closing the
reads) and are canceled on state exit. Main exposes an individual
GET and has no replay or list for an unknown ID. Treat events and REST as one monotonic state stream: snapshot
an evidence sequence on read start, apply only a current matching response, and drop reads overtaken by
newer authoritative evidence. Terminal evidence, once applied, closes the slot.

An accept 409 with code `conflict` or `ring_expired` can mean another callee session won or the call became
terminal. Keep `accepting`, as for
ambiguous 5xx (including provisioning 503), request timeout or transport failure. Preserve the original
local intent and deadline. Increment the read sequence and mark one fresh guarded GET owed **after** that
response or failure. If an older read is in flight, let it settle or time out without satisfying the obligation,
then dispatch the owed read exactly once before scheduling the normal interval. If none is in flight, dispatch
immediately. An accepted read already observed before failure remains observed acceptance but cannot settle
the failed attempt's outcome without current positive ownership proof. While POST is unresolved, record
accepted hints and unmarked accepted reads without ending the pending intent or granting media. A fresh ringing
read keeps polling. A matching cancelled or ended read ends the slot with its authoritative terminal reason.
A fresh accepted read after conflict or ambiguous failure can join with positive proof. An accepted read with
`acceptedByThisSession: false` or unavailable proof ends `answeredElsewhere`, without a token, mic or `end`.
A matching positive GET or accept POST consumes the local intent once before advancing to `joining`. Keep
the consumed status on the original intent through POST settlement so the later reply cannot trigger another
join or compensating `end`. Mark the intent abandoned only if it was retired before either confirmation
consumed it.
Never replay the accept. A decisive accepted action reply with no positive proof also ends `answeredElsewhere`.
Teardown cancels both the timer and the owed read.

Thread optional `AbortSignal` from the controller through the call adapter and pinned `ApiClient` request spec
into `fetch` for reconcile and token requests. Timeout aborts and invalidates the read sequence and frees the
logical request slot even if transport ignores abort. Retain the session/slot/ID and sequence fences before
application or reschedule. A late same-session 401 of our server still goes through scope close. Do not rely on aborting
create or accept to undo the server action, and keep results available for authorized compensation.

## Token acquisition and provisioning retries

Fetch only with bodyless `POST /v1/calls/:id/token`. Accepted GET can precede room readiness. Budget 10 seconds
from entry to `joining` for token acquisition, including time in flight and sleeping, at most four attempts,
with delays of one, two and four seconds after each retryable failure. First attempt is immediate. Retry a
transient 5xx, including provisioning 503, or a transport failure/timeout while budget remains. Bound each
request by the remaining budget. A 429 may retry only with a valid `Retry-After` that fits in budget, using
the greater of that delay and the scheduled backoff. An absent or invalid hint, or one beyond budget,
ends the attempt with a fixed rate-limit notice. Expose the header only through the token adapter's typed
error. Other 4xx are terminal, including missing call, invalid request, conflict, ended/expired or no longer
eligible responses. Every 403, whatever its code, means the call is over for this phone and reads "The call ended.":
the route answers `not_accepted` after a hang-up and `not_friends` after a block, and the two must not read
differently (F-T-041-781). Our server's 401 destroys the scope; any other 401 is a transport failure. Schema, URL, lifetime and signaling
policy failures are terminal. Exhaustion tears down once. No retry can start at or beyond the budget, after
a terminal event or for a retired generation. At most one accepted token advances the room to connect.

Implementation note (slice 2c.2): the controller hands the media adapter a lazy `token()` provider with each join
request. The 10 s budget starts when the call enters `joining`, not at the first ask; repeated asks share one
acquisition, a failure stays failed, and a cached token that expired or whose slot was aborted is refused. A
`JoinFailure` carries only the fixed reason `connection_error`, `rate_limited` or `ended` (a 403 from the token
route), which becomes the ended reason.
`MediaJoin` exposes `state()` and `subscribe()`; the controller attaches one listener on the transfer to `active`,
rechecks the room synchronously (a disconnect in the handoff retires the call), ignores notifications of any older
slot, and detaches on teardown. `connected` in the snapshot is the pure predicate over that state.

Implementation note (T-041 S4e, D-302): the other person not being in the call. The room adapter reads the SDK's
`remoteParticipants` (filled on connecting without an event) and listens for `participantConnected` and
`participantDisconnected`; `MediaState.peerPresent` carries it. While the call is `active`, `peerAbsence` in the
snapshot is `notYet` ("Waiting for X…", also before our audio is published), `left` after they have been gone for
`PEER_GONE_SHOWN_MS` (2 s: "X is not connected. Waiting…") or null. An end learned from the server (`call.ended` or a
read) after at least `PEER_ABSENT_END_MS` (20 s) of one unbroken absence is `peerAbsent`: "X is not connected. The
call ended." Under 20 s it reads like any end, so a block and a hang-up look the same. Our own hang-up, block or
sign-out never names the other person. No text names a number. Our own room reconnecting still ends the call, so
nothing is carried over a reconnect. The server's 30 s start at another moment, so the third text can be missed and the
plain one is shown. The status line is a polite live region on Android only; iOS announces nothing yet.

Validate the strict `roomTokenResponseSchema` with `resolveAppEnvironment` and `allowsLoopback`. Require
`0 < expiresAt - now <= 60 seconds` at receipt and require unexpired credentials again after audio setup
immediately before connect. Staging and production require a canonical `wss://` DNS origin. Only development
and test permit loopback `ws://` in origin validation. D-113 requires `wss://` whenever the SDK would send the
room JWT, with one exception (D-241 Q2(a), D-269): a build with `__DEV__` in development or test may send it over
`ws://` to a loopback address, for the local LiveKit server.
Unknown or inconsistent policy fails closed. Use one authorized join attempt and bound connect by a finite
timeout. Drop expired or stale credentials without SDK entry.
The backend continues to enforce room eligibility. D-004 governs server-side removal during outages.

## Native capture and connectivity

Use an audio-only Room with microphone and camera disabled at connect. Configure no automatic publication.
On connected resolution, transfer the room and listeners from joining to the new active generation in a
single synchronous transition, then enter the following sequence:

1. Request mic permission separately from acquisition. Recheck session, active generation, ID and room after
   the permission settles. A denial tears down, and a late grant makes no native acquisition call.
2. Acquire a single audio track via an adapter with no hidden permission request or automatic reacquisition.
   Recheck the lease at native dispatch and at track creation. Register the handle before asynchronous
   publish. If revoked, stop immediately and return no track for publication.
3. Publish that exact owned track only after another ownership check. Serialize mute/unmute for that room,
   target the known track and avoid an SDK unmute path that implicitly creates a new track. Check permission,
   session, room and capture lease before native acquisition, publication and unmute, and after each await.
4. On teardown synchronously invalidate the native capture lease and stop its existing handles. Keep cleanup
   for newly returned handles and partial or late publication/unmute. Stop and unpublish by identity even
   when teardown already stopped a prior handle. Never operate on the new call's handles.

The pinned WebRTC permission path can dispatch acquisition after a late grant. A plain JS promise guard at
its return cannot establish physical mic behavior during in-flight native acquisition. The app-local adapter
must fence native acquisition and revocation at the same serialized boundary, own cancellation or stopping
of any pending source, and prevent it from starting once revoked. Prove that boundary on Android and iOS.
If the pinned stack or app-local bridge cannot provide it, leave capture disabled on that path. A bridge
double establishes dispatch ordering. Native tests must also observe actual mic/source stop and no late
capture after cancellation. No runtime camera access or recording.

`connected` is true exactly when the owned room is connected and its owned local audio publication has the
expected track, the native track is live and enabled and neither native, SDK track nor publication reports
mute. Recompute on room, publication, mute and track-end changes. Show transport and mute independently.
A disconnect during join, listener transfer or publication retires the slot. Attach current listeners on
transfer and synchronously recheck connection to catch a disconnect in the handoff. A queued old callback
cannot disconnect the room successfully transferred to active. Use current-room speaking events for display.

## Native audio lease and completion

Register LiveKit globals once and avoid competing automatic native audio session management. Configure
earpiece priority before Room connect, respecting an attached wired or Bluetooth headset. Handle speaker
selection and device changes through one process-wide serialized queue. Every command checks its session
identity, `gen`, `callId` and unique lease. Transfer the lease explicitly with the room at joining → active
in the same synchronous ownership transition. Old-generation commands lose eligibility after transfer.
Session replacement cannot reuse the old lease even if the numeric generation is reused.

Advance the queue only after acknowledgments that native start, stop and routing/configuration actually
completed. On Android the stock promise can resolve after posting to the handler. Use a completion barrier
on the same native handler, acknowledged from inside the operation after applying it, with resulting
session/route state. On iOS await applied audio-session state on its audio queue. A timed delay or JS
promise resolution alone cannot serve as the barrier. A failed or uncertain stop holds the lease until
native quiescence is confirmed, and a start that cannot obtain that confirmation fails closed. Recheck
ownership after each acknowledgment. This ensures B cannot begin while A's queued stop could still execute.
Synchronous local track stop remains independent of the audio queue.

Implementation note (slice 2d.2): `audioQueue.ts` is the single process-wide queue. Leases are unique for the life of the
process (never keyed by the numeric generation); `close` revokes synchronously; `transfer` moves native ownership to a
new lease only from a confirmed native session; stop runs only for the lease that owns native audio, so a late stop of A
after B started is a no-op; a start acknowledged after its lease was closed is stopped at once; a start while another
lease owns a session fails closed, and after an unconfirmed stop the next start first re-checks quiescence and fails
closed if it cannot confirm. The native bridge (`AudioBridge`) is an app-local seam that must acknowledge from inside
the native operation; the Android handler-barrier and the iOS audio-queue acknowledgment are follow-ups that need the
physical-device measurement (D-004), not provable in JS.

Implementation note (slice 2d.3): `liveKitMedia.createLiveKitMedia` is the `MediaPort`. Join order: open a unique audio lease and
start native audio (earpiece priority), ask for credentials, connect through `connectRoom` (D-113), resolve when the room is
connected; anything gained before a failure or abort is released. The controller then attaches its listener, confirms the
room and calls `MediaJoin.beginCapture()` once. Capture is behind ONE explicit switch, `captureConfig.NATIVE_CAPTURE_ENABLED`,
which ships `false`: the pinned WebRTC permission path cannot be proved to keep the physical microphone closed when a call is
retired mid-acquisition (probe 104), so until the app-local capture bridge is measured on physical Android and iOS devices
(D-004) the room connects listen-only and `connected` stays false. With the switch on: permission, then acquisition fenced to
the lease and cancellable, the track registered before the asynchronous publish, then publication; a denial or failure is a
disconnect to the controller. `release` stops the local track first, starts the disconnect (a second stop on a throwing or
rejecting disconnect), unpublishes by identity, closes the lease and queues the audio stop. Startup (`index.ts`) installs the
egress guard before registering the LiveKit globals (`nativeInit.ts`).

## Signaling credential containment

D-113 requires a small reviewed app adapter that refuses any SDK request carrying the room JWT outside
validated `wss://` signaling (or the loopback `ws://` of D-241 Q2(a), below). The PROJECT.md exception remains unchanged, with no SDK fork or dependency
change. Pinned `livekit-client` 2.26.3 generates an HTTPS `/rtc/validate` fallback carrying `access_token`
after a failed WS upgrade. The adapter checks the signaling scheme before SDK entry and installs a fetch
guard for the life of the process. The pinned SDK uses global fetch for validation. Normalize string,
URL and Request inputs. Refuse HTTP(S) validation and any HTTP(S) request with the room-token query parameter
before delegating to native fetch. Refuse the SDK's region-discovery HTTP path, which can carry the room JWT
as a bearer header, and keep SDK Cloud region discovery and SDK token sources off the approved self-hosted
path. Verify the pinned SDK's credential-bearing egress against the guard, including URL and header forms.
If a credential-bearing path cannot be guarded, withhold Room connect. Refuse validation with a fixed error,
report a connection error for the failed call and disable automatic connect retries after failed upgrade.
Keep the guard installed through abort, teardown and any delayed SDK work.

Implementation note (slice 2d.1): `fetchGuard.ts` wraps the global `fetch` once, never unwraps, and refuses (with the
fixed `credential_egress_refused`) any HTTP(S) request whose URL names `access_token`, is an `/rtc/validate`,
`/rtc/v1/validate` or `/settings/regions` path, or contains a registered room JWT in the URL (raw or decoded) or in any
header value; unparseable URLs are judged as network egress. `liveKitSignaling.connectRoom` is the only way the JWT
enters the SDK: canonical `wss://` DNS origins only, guard installed, credentials unexpired, slot not aborted, SDK log
silenced and the token registered with the guard before `room.connect` with `maxRetries: 0` and a finite timeout; every failure is a fixed `SignalingError` code. The real pinned `livekit-client` 2.26.3 is exercised by
`liveKitSdkContainment.test.ts` (including the unguarded control that reproduces acceptance probe #106).

Loopback exception (D-241 Q2(a), D-269): `connectRoom` also accepts `ws://` or `wss://` on `127.0.0.1`, `localhost` or
`[::1]` when the build has `__DEV__` AND the environment is development or test. Staging, production, an unknown
environment and any build without `__DEV__` refuse it before the SDK is entered; no argument overrides the build flag.
The layers (environment resolution, token schema, signaling gate) are not independent: they share one root, `__DEV__`.
The SDK's fallback after a failed loopback upgrade is `http://`, which the same fetch guard refuses.
`releaseBundle.test.ts` checks a Metro `dev: false` bundle of the gate, not an installed APK. Before beta, release
builds still need an Android block on cleartext to localhost (T-039).

Pass credentials in memory to the owned join only. Suppress SDK logging before it sees credentials and keep
app logging, errors, telemetry and request inspection to fixed codes. Never forward raw SDK errors or URLs.
The REST session credential stays in the authorization header or the app event socket subprotocol.

## Call runtime and session ownership

**To settle before calls are switched on (T-033 S3c, D-342):** the call runtime lives in the session scope, which lives
as long as the running app and not as long as a screen. Taking the screen down therefore ends no call: it would go on
with no screen until a screen returns or the app's process ends. The event socket belongs to the screen, so without a
screen no events arrive either: a hang-up or a block by the other person is not heard. A microphone that is on with no
screen must not happen. Neither capture nor calls may be switched on until that is settled and tested.

Implementation note (slice 2e.1): `callRuntime.createCallRuntime` composes the call API, the room adapter and one
`CallController` for one signed-in session and subscribes it to the session event bus. It implements `ScopeOwned`: a
scope close (a 401 closes it synchronously) unsubscribes and destroys the controller before anything else can be sent,
and the sign-out drain hangs up the live call (local teardown first, one REST `end`), closes, and resolves once the
runtime's tracked `act` requests settle, bounded by the scope's 5-second drain timeout (T-033 S3). The sign-out
(`DELETE /v1/session`) is sent after the calls have ended or after five seconds, whichever comes first, so a hang-up that
is still pending at that cutoff can be overtaken. `sdkMediaRoom` wraps one
audio-only SDK `Room` for one call (`connected` mirrors the SDK state, connect options pass through with
`autoSubscribe`). `publishAudio` publishes the raw audio track the capture bridge owns (`PublishableCaptureTrack`) as the
microphone and never asks the SDK to open one. The microphone can open while a publish is still negotiating and stays open
until the connection closes, so a disconnect, a failed publish and a late publish stop the track and disconnect. A lost
or reconnecting room stops the track and is reported as a disconnect, which makes the controller release the room: an
SDK reconnect therefore ends the call (to be revisited before beta).
`readPublishTransport` returns only the transport and remote port of the publishing connection, never an address.
`nativeBridges.createUnavailableNative` is still the shipped native stack while `NATIVE_CAPTURE_ENABLED` is
false: audio start fails (the join
fails closed with `connection_error` and one `end`), capture permission is denied, no track is acquired. Callee Accept
ships off through `rollout.CALL_ACCEPT_ENABLED = false` (D-112). The flag-on native bridges are the D-004 device
follow-up.

Implementation note (slice 2e.2): `viewmodel/callUi.ts` turns a snapshot into the overlay model (title, status, note,
actions, whether Report and Block show) and ended reasons into fixed texts; reasons that would reveal a friend's
settings, a block, a suspension or an age check read neutrally. A press goes to the controller with the gen and call
id that were DISPLAYED (`runCallAction`). `calls/snapshotStore.ts` gives `useSyncExternalStore` a stable snapshot.
`calls/callScope.ts` creates the one runtime through `scope.owned("calls", ...)` on the scope's pinned client and bus
(null once the scope is draining or closed). `ui/CallLayer` sits above the main signed-in screens (not the profile-setup and profile-wait screens: follow-up
F-T-015-606); the room adapter's SDK `Room` is created per join (the `livekit-client` module itself may evaluate at
startup through `@livekit/react-native`, which issues no request at evaluation, and `connectRoom` refuses without an
installed egress guard). Block on a call, a chat and a profile goes through `controller.blockPeer`
(`SafetyPanel.blockPeer`), so a same-peer Block stops media before the request; a failed block says so and does not
report "blocked". The chat Call button exists only while `rollout.CALL_START_ENABLED` is true (ships false: with the
unavailable native stack a started call could never connect). Both rollout switches flip with the D-004 device
measurement.

Fix pass (F-T-015-601, 602): a (un)mute that settles after teardown stops the owned track again and unpublishes the
owned publication by identity. `refreshTriggers` re-reads the live call (`controller.refresh()`) on every socket
`open` (the handler in `SignedInApp`) and on every app foreground (`CallLayer` through `AppState`), including during
joining and active. Known follow-ups, none reachable while the rollout switches are off: mute, speakerphone and
speaking indicators exist in the room adapter but have no controller intent or overlay control yet (F-T-015-607), and
a mute requested while `publishAudio` is still pending returns early in `liveKitMedia.ts` before the raw track is
disabled and is applied only after the publish resolves (F-T-039-61; fix before S5); the
native audio queue must be process-wide when the flag-on bridges land (F-T-015-604); the call overlay should also
mount on the profile-setup and profile-wait screens (F-T-015-606).

## Phase 2 acceptance and mutation tests

Start Phase 2 with failing tests adapted from the review artifacts cited below. Use a fake clock, deferred API,
Room and native promises, and an ordered call log. Run the signaling containment test against the actual
pinned JS SDK with a synthetic failed WebSocket upgrade and an intercepted **underlying** fetch and log sinks.
The strict case asserts no JWT reaches HTTP(S), error/log sinks or telemetry, including after retirement.
A signaling positive control observes the synthetic JWT only in the allowed WS upgrade. Removing the fetch
guard must expose the fallback to the underlying spy. All tests below use synthetic credentials and intercepted
transports.

For each row and each independent guard, keep other predicates true, assert the protected effect at the
decision point, and include a matching success control. Introduce one mutation at a time, record the exact
test and failing assertion in the Phase 2 report, then restore the guard and rerun the clean suite. If a later
action could mask a missing guard, assert before that action. Treat the matrix as required coverage.

| Planned Phase 2 test | Distinguishing cases and assertions |
| --- | --- |
| Incoming acceptance fails closed | With rollout off, ring and Decline work but an Accept UI or controller intent sends no POST. Exercise unsolicited WS and GET separately with no local intent. Assert `answeredElsewhere`, zero token, Room, permission and capture calls. Wrong-ID hint leaves the ring intact. Simulate identical legacy replies with the rollout enabled and assert neither session can join. With the marked contract, only the proven winner progresses. |
| Mismatched accept reply | With positive proof otherwise present, vary ID, caller, callee, role reversal, friendship and accepted state one at a time. Assert teardown and no media or action toward a foreign ID. A fully matching proven reply joins. |
| Accept expiry, Close and compensation | Assert expired state, incremented `gen` and overlay release **before** Close, then resolve accept while B is live. Also run at exact deadline with timer held, and Close before deadline. A proven abandoned success sends one end for A. An unproved reply, hint or callee decline conflict never ends the winner. |
| Dropped acceptance and provisioning | With the socket still open, a matching accepted poll advances only the original caller and joins once after a token 503 then success. Vary caller ownership, ID, retry timing, four-attempt and 10 s caps, transient failure, 429 with valid/invalid/excessive hints, terminal 4xx and teardown during delay/request. Check no token retry, Room or capture past the applicable gate. |
| Ambiguous accept and owed read | Hold a pre-failure GET across 500, 503 or timeout, vary ringing/accepted snapshot and resolution vs timeout, and require exactly one post-failure GET despite coalescing. Test duplicate hints, abort reaches fetch, ignored abort cannot apply/reschedule, no replay, positive marker vs absent marker, late reply after Close, and socket/foreground refresh for every known live state. |
| Accept conflict precedes first poll (F-T-015-201) | Drop the accepted hint on both open sockets and deliver the losing 409 before the first poll. Assert an immediate guarded GET while intent is live. Return accepted with a false marker and expect `answeredElsewhere`. Repeat with cancelled and ended replies and assert the corresponding terminal reason. All cases have zero token, mic, `end` and accept replay. |
| Positive GET consumes accept intent (F-T-015-202) | Hold the positive POST reply, let a matching positive GET advance to active, then release the POST. Assert one join and zero `end`. Close before either proof in a separate case and assert one compensating `end` for proven abandoned success. |
| Marked REST negotiation (F-T-015-204) | In a coexistence fake server, return the marker only when `Call-View: 2` is present. Assert the actual pinned transport header separately on accept POST and recovery GET and verify the normal strict projection. Remove the header on each path in turn and assert the legacy unmarked reply cannot authorize a join. |
| Block before REST and event-only Block | At Block API entry assert track stopped and disconnect started, then hold pending and fail the request. Run overlay, chat and profile paths, same and different peer, report/Block on each surface and report during start without ID. Matching block event alone tears down. Block during pending start forces late create compensation. Resolve Block A with B active and assert identical B generation, notices, room and track. |
| Disconnect fallback and late native work | Distinguish stop before disconnect from the second fallback invocation on throw or rejection. Delay permission, acquisition, publication and unmute independently across retirement on both platforms. Assert no acquisition on late grant. Record stop count before late settlement, then require a new stop and identity-specific unpublish for a fresh or re-enabled handle, including partial rejection. |
| Connected and join invalidation | Start true, then vary room connectivity alone, publication presence, ownership and audio kind, track presence, ready state, enabled, native mute, SDK mute and publication mute independently. Check callback updates and mute recovery. Disconnect before connect settles, during transfer and while publishing. Invoke a queued joining callback after valid transfer and verify the new owner stays intact. |
| Stale mute, route and audio stop | Keep B's desired mute/route opposite to A's late result. Assert native command order plus snapshots. Pause the native handler after A stop is enqueued and require B waits for acknowledgment. Test stale stop after B, stale start, route failure, transferred lease, and session replacement with reused numeric gen. Exercise headset precedence and earpiece configuration before connect. |
| Hang-up actions | Test ringing caller cancel, ringing callee decline and proven accepted end including joining. Test stale ringing GET after acceptance, caller cancel conflict then accepted GET, callee decline conflict without proof, proven correction once, and no correction of a busy decline. |
| Deadline and early delivery | For both ring directions assert live at deadline minus 1 ms and gone at equality without WS, including foreground with delayed timer. For pending create, hold timer past 10 s and resolve with a later server deadline. Vary late ringing, accepted, terminal and wrong participants, repeated start to same peer, accepted creation, early acceptance plus terminal, overflow requiring fresh GET, duplicate retired rings, and a distinct busy ring. Check stale null-ID UI intent is ignored. |
| 401 and sign-out fences | Deliver delayed 401 through the real pinned transport for A while B is active. Assert destruction before the caller has the reply. Sign out while another resource drains and assert the same before its completion. Resolve old start/accept/token and conflict work after close and assert zero additional sends. Old-session 401 leaves replacement active. |
| Token TTL and build policy | Test zero, negative, exactly 60 s and +1 ms. Let valid credentials expire behind audio setup and retire a separate join before token resolves. Forbid SDK entry in both cases. Test loopback by build, release claiming dev/test, unknown environment, nonloopback ws, wss IP, malformed origins and valid DNS. |
| SDK credential containment | Force failed WS upgrade in the installed 2.26.3 Room and intercept underlying fetch and all log sinks. Assert a connection error and no token-bearing HTTP(S), including a late fallback after teardown. Check bearer-token region lookup is refused and a loopback `ws://` origin cannot send a token outside the D-241 Q2(a) case. Verify an unrelated authenticated app REST request and allowed `wss://` signaling as positive controls. |

### Saved reproductions to port first

All references are under `ship/reports/review-artifacts/T-015/`. `p1-astra-findings.json` records the findings,
and `p1-astra-results.txt` records the observed counterexamples.

| Finding | First failing test source |
| --- | --- |
| F-T-015-101 | `p1-astra-probes.cjs` #101, identical accepted reply in two sessions → incoming acceptance fails closed. |
| F-T-015-102 | `p1-astra-probes.cjs` #102, loser can end winner → accept expiry and proven compensation only. |
| F-T-015-103 | `p1-astra-probes.cjs` #103, accepted before provisioning → dropped acceptance and bounded retries. |
| F-T-015-104 | `p1-astra-probes.cjs` #104, late permission grant invokes native bridge → delayed permission and capture stop. |
| F-T-015-105 | `p1-astra-probes.cjs` #105, handler start overtakes pending stop → native completion barrier. |
| F-T-015-106 | `p1-astra-probes.cjs` #106, real SDK HTTPS validation on failed upgrade → credential containment. |
| F-T-015-107 | `p1-astra-matrix.md` #107, masked expiry, stop and connectivity mutations → decision-point assertions. |
| F-T-015-108 | `p1-astra-matrix.md` #108, stale ringing read across accept failure → owed fresh read and abort fence. |
| F-T-015-109 | `p1-astra-matrix.md` #109, delayed start timer, terminal precedence and listener transfer → deadline and early delivery. |
| F-T-015-110 | `p1-astra-matrix.md` #110, chat/profile Block and post-close REST → safety surface and session tests. |
| F-T-015-201 | `p1-r2-astra-matrix.md` #F-T-015-201, 409 before first poll → guarded recovery read. |
| F-T-015-202 | `p1-r2-astra-matrix.md` #F-T-015-202, positive GET before POST reply → consumed intent. |
| F-T-015-204 | `p1-r2-astra-matrix.md` #F-T-015-204, legacy REST view → header negotiation on both requests. |

## Design critique answers

1. **Callee ownership.** D-112 requires a positive T-014 marker for this session plus the local accept intent.
   Keep inbound Accept disabled until the contract and backend are deployed and verified.
2. **Native capture.** The installed combined permission/acquisition call cannot prove cancellation. Separate
   permission, acquisition and publication, fence native source creation and revoke its lease on teardown.
   Require Android and iOS native evidence before enabling capture.
3. **Starting deadline.** Use 10 seconds from intent, checked at equality and before adopting the server deadline.
4. **Reconcile interval.** Use two seconds after state entry and each settled read as the initial cadence.
   Keep one logical read in flight and bound it by the original ring deadline. An accept 409 or ambiguous
   failure owes a fresh read ahead of the normal cadence.

## Phase 2 fix pass (F-T-015-701 to 716)

Implementation decisions taken while closing the Astra review of the slices. Each is covered by the reviewer's saved
reproduction (`p2-astra-<PR>.test.ts`) and by behaviour tests named after the finding.

- **701 reads per generation.** Every transition closes the slot's reads and gives the next slot its own, so a GET
  started in one state is aborted and can neither apply nor absorb a refresh in the next. An answer also applies only
  while its own slot epoch is current.
- **702 overflow.** `verifyPending` (overflow, until a read is applied) and `acceptedObserved` (any acceptance evidence,
  decides `end` versus `cancel`) are kept apart. A ringing read never settles known acceptance.
- **703 deadline.** The bound deadline is checked again after publishing the bound slot, before any join.
- **704 token.** A successful response is refused when the 10 s budget ended, even if its timer never ran.
- **705 audio.** A lease with a native stop in flight cannot be transferred. A queued stop that has not reached native
  yet does not block the transfer and then stops nothing (stale).
- **706 abort.** The adapter releases at abort, so a pending connect is disconnected at once. A connect that succeeds
  later is disconnected again (`compensateLateConnect`).
- **707 late publication.** The track is stopped before anything is awaited.
- **708 lease.** `beginCapture(activeGen)` first transfers the lease to the active generation; a refusal fails closed.
- **709 handoff.** A handle whose room is not connected is released and never published as `active`.
- **710 Block failure.** The call layer keeps the failure for the ended slot's generation and offers Block again.
- **711 stale Block.** The overlay's Block control refuses unless the displayed generation and call id are current.
- **712 Call handler.** Needs a server-confirmed consent state for this friendship that is warmed up and mutual. The
  signed-in app passes none yet, so no Call button appears until the consent UI feeds it (D-117 keeps the switch off).
- **713 string bodies, 715 origin path.** The egress guard also scans string and `URLSearchParams` bodies (other body
  kinds cannot be read synchronously and are not claimed); the signaling adapter accepts only a path-free origin.

Round 2 (D-123):

- **721 reentry.** `move()` voids its own transition when closing the old slot's reads (an abort listener may call Block
  or hang up) already moved the controller on.
- **724 handoff cleanup.** A disconnected handoff retires the call first and only then releases its handle, so a
  re-entrant event during the release cannot retire a replacement call.
- **705 stop settlement.** The `stopping` guard is cleared only after ownership and uncertainty were updated.
- **723 late Block.** A late Block result writes or clears the failure state only for the runtime and ended generation
  that issued it.

## T-039 S2 open items deferred to S4 (on-phone measurement)

- **F-T-039-107 (native debug log on immediate revoke).** After an immediate revoke during `publishAudio`, the
  installed Android WebRTC module (`WebRTCModule.java`) can emit a debug log naming the short-lived local track ID
  when `mediaStreamAddTrack` runs after `mediaStreamTrackRelease`. Left open for T-039 S4 to measure on a physical
  Android phone.
- **F-T-039-108 (extra SDK-created native stream).** `LocalTrack` creates a separate `MediaStream` that is not
  released by track release on disconnect (`mediaStreamCreate` without a matching `mediaStreamRelease`). Left open
  for T-039 S4 to measure on a physical Android phone.
