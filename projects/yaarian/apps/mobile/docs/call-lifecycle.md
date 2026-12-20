# T-015 Phase 1 mobile call lifecycle

## Base and sequencing

The design targets main at `a1e7c31`. T-010's `SignedInApp` owns navigation and the event socket, and `ChatScreen`
opens from a server-listed friendship. T-018's sync design and T-023's shipped session scope put the pinned
`ApiClient`, `EventBus` and session-owned objects under `AppRoot` and `ScopeOwner`. The shipped tree still parks
the consent toggle and settings UI. The call button will read existing call consent for the current friendship
and require confirmed mutual eligibility. The backend remains the authority for starting, accepting and joining.
There is no call entry point from discovery or a stranger profile.

Open PR #70 adds shared settings types `CallSettingsUpdate` and `CallSettingsState`. Open PR #76, stacked on #70,
changes mobile `src/api/client.ts` to parse settings replies with `CallSettingsState`. Open PR #71 is the backend
consent revision slice being reworked under D-106. All three are off main at this base. T-015 is independent of
them and makes changes only under `apps/mobile/`, with the existing dependencies and shared contracts. Call
paths, schemas and methods live in a separate call adapter. Reuse the pinned client's generic request transport
through a small transport-only seam outside the imports and settings methods touched by #76.

Expected Phase 2 files, grouped by implementation slice, relative to `apps/mobile/`:

1. Controller and wire contract in `src/calls/CallController.ts` and `src/calls/callApi.ts`, with the transport seam
   in `src/api/client.ts` and deployment policy from `src/config.ts`.
2. Media and audio queue in `src/calls/liveKitMedia.ts` and `src/calls/audioQueue.ts`, plus native initialization
   in `index.ts` as needed. The controller and adapter tests go in `__tests__/callController.test.ts`,
   `__tests__/callApi.test.ts` and `__tests__/liveKitMedia.test.ts`, with fakes in `test-support/callFakes.ts`.
3. Lifetime and UI wiring in `App.tsx`, `src/sync/sessionScope.ts`, `src/SignedInApp.tsx`, `src/screens/ChatScreen.tsx`,
   `src/screens/CallOverlay.tsx` and `src/ui/ReportPanel.tsx`, with integration coverage in
   `__tests__/callSession.test.ts` and `__tests__/callSurface.test.ts`. Reuse the safety panel's report form and
   route call Block through the controller. Keep the overlay at the signed-in root across chat and tab navigation.

## Controller ownership and state

One plain TypeScript `CallController` per signed-in session is owned by the session scope and uses its pinned
transport and bus. React subscribes to snapshots and sends intents tied to the displayed `gen` and `callId`.
The controller keeps the slot, authoritative server state, role, peer, friendship, deadline, local acceptance
evidence and media handles. UI state contains display-safe call information, controls and speaking indicators.
It contains no credentials or SDK objects.

At sign-out the controller's scope `finish()` destroys it synchronously before waiting on other scope resources.
At a 401 to any authenticated request for that session, including an older call request, the pinned transport
closes the scope before delivering the failure. Scope `close()` also destroys the controller synchronously.
Destruction revokes ownership, unsubscribes and tears down media. A 401 carrying an older session token is scoped
to that session. No screen unmount drives sign-out or media ownership.

| State | Entry and authority | Transitions |
| --- | --- | --- |
| `idle` | No live slot. | Start from a confirmed eligible friendship → `outgoingStarting`. Valid incoming ring → `incomingRinging`. |
| `outgoingStarting` | Reserve the slot with peer and friendship before `POST /v1/calls`. The server assigns the ID. | Current matching reply binds the ID and server deadline → `outgoingRinging` if still ringing. Matching early acceptance can subsequently authorize `joining`. Terminal reply, deadline, failure, Close, leave or Block → termination. |
| `outgoingRinging` | Bound server ID, caller role. | Matching `call.accepted` or a current authoritative accepted GET for this outgoing call → `joining`. Terminal event/read, deadline, Close, Cancel, leave or Block → termination. |
| `incomingRinging` | Valid full `call.ringing`, addressed to this account, with expected peer and friendship and a live deadline. | Accept → `accepting`. Accepted event/read without local intent → `ended(answeredElsewhere)`. Deadline, Close, Decline, leave, Block or terminal event/read → termination. |
| `accepting` | Record the local intent before sending `accept`. The ring deadline still runs. | Current matching accepted action reply before deadline → `joining`. HTTP 500 or an ambiguous transport failure keeps the intent live for bounded reconcile. Mismatch, definitive failure, deadline, Close, leave, Block or terminal event/read → termination. |
| `joining` | Own acceptance evidence captured. Fetch a token and connect an audio-only room with capture disabled. | Current, successful room connection → `active` at the publication boundary, then acquire and publish local audio. Token/connect failure, disconnect, terminal event/read or local termination → teardown. |
| `active` | Connected room and permission to begin capture for this generation. UI can still show connecting while publication is pending. | Current audio operations update the snapshot. Activation failure, disconnect, terminal event/read or local termination → teardown. |
| `ending` | Invalidate ownership and detach media synchronously. | In the same action → `ended(reason)`. Remote cleanup may still be in flight. |
| `ended(reason)` | No live media. Expiry immediately releases the overlay. | Dismiss → `idle`. A fresh eligible call can first dismiss the terminal snapshot. Destruction clears it. |

## Generation, deadlines and teardown

Every state transition increments `gen`, including ID binding and entering `ending`, `ended` and `idle`. Each
async operation captures the session identity and generation, slot `gen` and `callId` at launch, plus the
specific peer, role and media handles it needs. An outgoing start captures a null ID and the pending peer and
friendship. Only its current matching reply can bind the assigned ID. After any transition, new work uses the
new generation. At `joining → active`, explicitly transfer the connected room and replace or rebind its
event listeners to the new generation before starting publication. Recheck captured ownership before work
starts, after each await, and in callbacks. Mute, route and speaking updates do not change the lifecycle state.
Serialize mute commands per room and route commands through the audio queue below.

On Close, Decline, Cancel, Block, leave, expiry, terminal signaling or session destruction, first bump `gen`,
cancel timers, detach the room and listeners, clear `connected`, synchronously stop all known owned local
tracks, and initiate room disconnect. If disconnect throws or rejects, explicitly stop the detached room's
owned tracks again. Unpublish by captured track identity. Retain the old room's cleanup handles until its
pending operations settle. Finish the local transition and release the live slot without waiting for network
or native cleanup. Only then send applicable REST, with the original ID, role and peer. Block uses the pinned
client to block that peer, even while start is pending. A failed Block can show a fixed-code notice for its own
terminal view. The call stays closed.

Hang-up chooses from last authoritative server state. Accepted uses `end`, ringing caller uses `cancel`, and
ringing callee uses `decline`. For an action conflict on the retired call, one guarded GET can select a
corrective action on the same ID. Never end a call known to have been answered elsewhere. Accept success
arriving after teardown has its own compensation below. Server terminal events and local ring timeout need
no redundant action. A pending start with no assigned ID cannot send a call action until its reply identifies
the original call.

Run the ring timer in `outgoingStarting`, `outgoingRinging`, `incomingRinging` and `accepting`. During start
use a provisional request deadline (proposed 120 seconds, the current maximum ring window, see question 3).
Main has no server `ringExpiresAt` until the start reply binds it. Once known, compare the absolute server
`ringExpiresAt` with the injected clock, re-arm on each ringing-state transition and check it before
processing acceptance and on foreground. At or beyond the deadline, transition to `ended(expired)` and
release the overlay immediately even if the socket or REST is stalled. Preserve the original deadline
while accepting. No late reply can extend it or restore the overlay.

Stale completions perform only the following cleanup, using captured resources. Rejected operations also
dispose of any partial resources they created. Session 401 is handled by the pinned transport independently
of call freshness.

| Late completion | Compensation for the retired operation |
| --- | --- |
| Start POST | If the returned call matches the original caller, callee and friendship, cancel that ringing ID or end that accepted ID. Terminal or mismatched replies and transport failures supply no cleanup target. |
| Accept POST | If it succeeded with the original ID, ordered participants, friendship and accepted state, send best-effort `end` for that ID through the original pinned transport. Terminal replies have no cleanup target. Never act on an ID supplied by a mismatched reply. |
| Reconcile GET or terminal action (including busy decline) | Discard. A conflict correction, if needed, belongs only to the original retirement operation and cannot publish state. |
| Token response | Drop the JWT and origin. No connect or media work. |
| Room connect or room callback | Stop tracks and disconnect the captured room if it gained resources. Ignore queued callbacks from detached listeners, with the explicit listener transfer at activation. A late connect to a retired room is disconnected again. |
| Track acquisition, publication, mute or unmute | Stop any returned or affected local track and unpublish it from the captured old room. A partial publication is cleaned by its captured track identity. No effect on the current room. |
| Audio start, route or stop | Discard the stale route result. Skip stale queued starts/routes. A superseded start that acquired the native audio session releases it in the queue before the next generation starts. Stops act only on their lease owner. |
| Block or report | Ignore the result for call state and notices after ownership changes. No media restart or teardown of another slot. |

## Mic invariant and server events

Local capture is authorized only in current `active`. For a callee, require the accepted reply to this
controller's own still-pending accept, with matching ID, ordered caller and callee, and friendship. A bare
accepted event or GET while `accepting` may record the server's accepted state for reconciliation, but cannot
authorize capture. An unconfirmed accept that later reconciles to accepted goes to `ended(answeredElsewhere)`.
For a caller, require matching server acceptance for its own outgoing attempt. The `call.accepted` event is the
normal path. Per the F-T-014-101 follow-up, an authoritative GET reporting accepted carries the same server
acceptance evidence for a current, bound outgoing call after verifying ID, ordered participants and friendship.
The caller still needs a connected room and the `active` transition before it can capture. A mismatch tears
down before any token or track request. Enter `active` synchronously immediately before the
first capture operation, with `connected=false` until a qualifying publication exists. Keep the permission,
track and publication operations separate where supported and guard each handoff. Stop and unpublish any
track returned after invalidation at the first observable point. The native boundary is question 2 below.

T-014 is in design on `agent/T-014-accept-marker-design`. T-015 proceeds on the current contracts. An incoming
call accepted elsewhere, or reconciled as accepted without local intent, fails closed to
`ended(answeredElsewhere)` with zero token requests and zero mic operations. Later a positive viewer-scoped
T-014 marker could supply acceptance evidence during reconciliation of a still-current local accept intent,
including a lost reply. It must match the original call and participants and pass the same generation,
deadline and terminal checks. Missing, negative or ambiguous evidence, or absent local intent, cannot open
the media path. The current direct-reply ambiguity is question 1 below.

Use the existing strictly parsed socket and session bus. Each event is a hint tied to the current slot:

- `call.ringing` carries the full call. Check recipient, peer/friendship and live deadline before presenting.
  Ignore a duplicate of the existing ring. While busy, decline a distinct valid incoming ring once using
  that ring's ID, with no slot transition. The wire action is `decline`. Keep retired and declined ring IDs
  through their ring windows so queued duplicates stay ignored after dismissal.
- Other `call.*` events carry only the ID. Match it to the validated slot, which fixes the peer. During
  `outgoingStarting`, hold early call events in a bounded buffer for that start generation and apply only
  the entries for the ID in the validated creation reply. Drop the buffer at teardown. A terminal event
  wins over acceptance. Duplicate events and events for superseded slots cannot reopen them.
- `block.applied` carries the blocked account ID only. Match it to the slot's peer and tear down without
  waiting for `call.ended`. During `outgoingStarting`, record a matching block against the pending peer so
  teardown happens immediately and the late matching start reply is cleaned up. Ignore other peers.
- Reconcile a known slot by `GET /v1/calls/:id` on every socket open and on foreground. Also run a bounded
  reconcile in `outgoingRinging` and `accepting`, even while the app is foregrounded and the socket is open.
  F-T-014-101 showed that a full server delivery queue can drop `call.accepted` without closing the socket.
  Propose a two-second interval after each settled read, at most one read in flight, with the original ring
  deadline bounding the poll and each read. Coalesce socket, foreground and timer triggers. Capture the
  current `gen` and `callId` in both the timer and GET, cancel the timer and abort the GET on state exit or
  teardown, and discard any late reply. Validate ID, ordered participants and friendship and discard reads
  overtaken by newer authoritative events or reads. Terminal state tears down. Main exposes an individual-call
  GET and has no list/replay endpoint to recover an unknown ID or a ring that was never delivered.
- An accept HTTP 500 or ambiguous transport failure can follow a server commit. Retain the pending intent
  within its original deadline and request an immediate coalesced GET. A ringing reply keeps the bounded
  reconcile running. An accepted GET alone cannot identify the accepting callee session. If the direct accept
  reply is still pending, keep waiting for it within the deadline. If it has failed ambiguously and there is
  no positive acceptance proof for this session, go to `ended(answeredElsewhere)` without a token or mic.
  Do not automatically replay `accept`. A future matching T-014 marker can resolve that ambiguity.

## Media, routing and room access

`connected` is true exactly when the owned room is connected and the owned local audio publication has a
track whose media track is live and whose publication and track are unmuted. An absent publication, an
absent or ended track, or a muted publication or track yields false. Recompute from room, publication, mute
and track-end callbacks. Display mute and transport status independently so a deliberate mute is clear.
A room disconnect or loss of the connected state during join invalidates it and blocks pending publication.
Use current-room speaking events for indicators only. Media is audio only, with no camera access or recording.

Audio routing is earpiece-first and respects attached wired and Bluetooth headsets. Register LiveKit globals
once. Use the pinned SDK's `AudioSession` under one process-wide serialized queue, shared across controller
replacements. Keep native configuration under that ownership policy, including opting out of competing automatic
session management where needed. Every command records the
controller/session owner, `gen` and `callId`. Start/route work rechecks ownership at execution. A stop releases
only its exact lease and cannot stop a newer call. Keep stale in-flight route work ahead of newer starts in
the queue, then apply the new call's default route. Explicit speaker selection and headset changes go through
this queue. The track stop on teardown is synchronous and independent of queue progress.

Fetch the token only with a bodyless `POST /v1/calls/:id/token` through the pinned transport. Validate the
strict `roomTokenResponseSchema` with the existing build policy (`resolveAppEnvironment` and `allowsLoopback`).
Require `0 < expiresAt - now <= 60 seconds` on receipt and an unexpired response immediately before connect.
Staging and production require a canonical `wss://` DNS origin. A `ws://` origin is allowed only on
loopback in development and test builds. Unknown or inconsistent deployment policy fails closed. Hold the
JWT only in the join operation and pass it only to LiveKit. The SDK's signaling transport uses the narrowly
scoped PROJECT.md room JWT exception and the local development rule. The app never constructs a token URL
or logs the JWT, origin with credentials, SDK signaling errors or session token. The session credential stays
in the REST authorization header or socket subprotocol. The backend enforces room eligibility and D-004
governs server-side removal during outages. Local track stop does not wait on the backend.

## Phase 2 acceptance tests

Use a plain controller harness with a fake clock, explicitly deferred API and room/media promises, and an
ordered log of teardown and REST. Also run the applicable media cases with LiveKit adapter doubles through
the installed native SDK boundary. Each named case or parameter row must fail when its guard is removed.
Record the guard, test and observed failure for each mutation in the Phase 2 report, then rerun the clean suite.

| Spec scenario | Planned test and assertion |
| --- | --- |
| Unsolicited acceptance or GET while incoming rings | `incoming accepted without local intent fails closed`, parameterized for socket and GET. Assert `answeredElsewhere`, zero token calls and zero capture. |
| Dropped caller acceptance on an open socket (F-T-014-101) | `bounded reconcile recovers caller acceptance without a socket reconnect`. Keep the fake socket open and app foregrounded, drop the event, return ringing and then accepted from the poll, and assert the current caller joins with no capture before `active`. Also cover a mismatched GET, teardown with a read in flight, and no polls or joins after the deadline. |
| HTTP 500 during accept | `ambiguous accept reconciles without granting callee capture`. Fail the POST with 500 after a simulated commit, reconcile while intent is live, then return accepted without a marker. Assert `answeredElsewhere`, zero token or mic calls and no accept replay. Parameterize a ringing read followed by expiry and a read completing after Close. |
| Mismatched accept response | `accept reply must identify the pending call and participants`, parameterized for a different ID, caller, callee and friendship. Assert teardown with no token, mic or action toward a foreign ID. |
| Pending accept, expiry, Close, late success | `late accept ends the expired call after Close`. Advance the clock, close the terminal view, resolve the accept, then assert an `end` for the old ID and zero token or mic calls. |
| Block while active with its response pending | `block stops capture before REST`. Hold Block pending and assert track stop and disconnect initiation precede the POST and the overlay exits. |
| Block event without ended event | `matching block event stops the room`. Emit only `block.applied` and assert teardown. Exercise an unrelated peer and a matching block during pending start in companion cases. |
| Block reply during next call | `late block result cannot change the next call`. Enter call B while Block A is pending and assert B's state and media remain owned by B when A resolves. |
| Disconnect rejects | `disconnect rejection explicitly stops owned tracks`. Reject disconnect and assert the explicit stop fallback on the detached room. |
| Late mic publication and late unmute | `retired publication is stopped and unpublished`, parameterized for publish and unmute across teardown. Release a deferred result after B starts and assert A's track stops and is unpublished from A only. |
| Undefined, muted or ended publication | `connected requires connected room and live unmuted local audio`, parameterized for a missing publication/track, a muted track/publication, and an ended track, with a live/unmuted positive case. |
| Disconnect during join | `disconnect invalidates outstanding join`. Disconnect before deferred connect resolves and assert retired-room cleanup, no activation and no mic. |
| Stale mute or speaker results | `old mute and speaker completions cannot update the next call`, separate deferred cases asserting B's snapshot, native route and track ownership. |
| Old audio session stop | `stale audio stop cannot release a newer lease`. Queue an old stop behind B's acquisition and assert no native stop of B, including across session replacement. |
| Hang-up chooses authoritative action | `hang-up sends the server-state action`, parameterized for accepted → end (including joining), ringing caller → cancel, and ringing callee → decline. |
| Locally expired incoming and outgoing rings | `ring expiry clears overlay without socket delivery`, parameterized for both roles with no WS events. Drive the clock to the server deadline and assert no live overlay or media. |
| Delayed 401 or sign-out | `session termination tears down media synchronously`, parameterized for a delayed same-session 401 and sign-out during another resource's drain. Resolve old media work after teardown and assert no live tracks, plus a new-session isolation case. |
| Token expiry exceeds 60 seconds | `room token lifetime is bounded`. Use 60 seconds, 60 seconds + 1 ms and an expired token. Assert rejected replies never reach room connect. |
| Insecure room URL by build | `room URL follows build environment`, parameterized for loopback `ws://` rejected in staging and production, accepted in development and test, and non-loopback `ws://` rejected in every build. Assert a secure DNS positive case. |

## Open questions for the design consultant

1. Main can return an already-accepted call to another callee session's concurrent accept POST. IDs and
   participants match in that case, and the response carries no accepting-session proof. Is that direct
   matching reply the intended M1 evidence under item 4, or must M1 fail closed when exclusive ownership
   cannot be established? Unsolicited events and GET results alone already fail closed.
2. Does the pinned native stack expose a cancellable capture boundary or a way to synchronously stop
   a track while acquisition/publication is unresolved? Confirm the adapter sequence that guarantees the mic
   invariant across a permission prompt, and the native test needed to validate it.
3. Approve a provisional 120-second request deadline for `outgoingStarting` until the server supplies
   `ringExpiresAt`, or choose a shorter request timeout? Both use server expiry as soon as the ID is bound
   and clean up confirmed late starts.
4. Is two seconds after each settled read the right polling interval for `outgoingRinging` and `accepting`,
   given backend load and call setup latency? Keep one in-flight read and the original ring deadline in either case.
