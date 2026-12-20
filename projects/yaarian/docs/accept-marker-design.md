# Recovering a lost call acceptance and protecting settings edits

[T-014 Step 0](../../../tasks/T-014.md) · M2 design proposal

- **A. Choose option 2.** A callee who tapped Accept can recover through a private REST boolean,
  `acceptedByThisSession`. The server already authenticates the session. The app still needs
  a live local accept intent before it can start joining.
- **B. Recommend conditional PUT in M2.** Use the settings revision from T-028 in `If-Match`.
  The human decides whether to keep this work (OQ-B below).

## A. One winner for the lifetime of an accepted call

The operation has a natural retry key. A call can transition from ringing to accepted only
once, and only the winning authenticated session can repeat that success. A client nonce
would also need session binding to prevent reuse by another session, private echo rules
and client storage across retries. Combining it with the boolean buys no additional
distinction for this operation. Keep `CallAction` unchanged. Never accept a marker as input.

The unit is a login session. Two independent logins on one account are distinct. A new
socket using the same credentials is the same session. Copies of one bearer credential
are indistinguishable to the server. Do not fingerprint hardware to tell them apart.

### REST and delivery contract

Use a strict REST call view in `packages/shared/src/calls.ts`, preserving both `Call`
refinements. Keep the base `Call` and `RingingCall` used for delivery free of the field.
The only added value is a non-coerced boolean. Apply the same projection to successful
call creation, `GET /v1/calls/:callId` and `POST /v1/calls/:callId/actions` replies,
including the result after room preparation. The create reply can race acceptance.

| Current state | Authenticated viewer | REST field after migration |
| --- | --- | --- |
| accepted | Callee, winning session | `true` |
| accepted | Callee, any other session or unknown winner | `false` |
| accepted | Caller, every session | `false` |
| ringing or terminal | Either participant | absent |

During expansion allow absence on accepted replies. Tighten to require the boolean there.
Reject even `false` on other states. The server must enforce the viewer rule independently
of schema validation. Nonparticipants still get 404. Use explicit allowlisted serialization
and `Cache-Control: private, no-store`. Never cache or share a projected response by call or
account, including in app state surviving a session change.

Keep `call.accepted` exactly `{ v, eventId, type, callId }` for both accounts and all their
sockets. Dispatch at the existing room-ready transition. No new event on accept retry, no
per-session fanout and no accept push. Rings, pushes, errors and other events stay
unchanged. The caller sees the same values and delivery rules whoever answered.
No session, device or install identifier, derivative, or indication of which device won
may reach the friend. Never expose identifiers or their hashes even to the winning
client. Keep the bit out of logs, telemetry, push, signaling and media. Log fixed codes
only, including on validation and database failures. Keep the existing random per-call
participant identity, display handle and room claims. No new JWT claim or metadata.

### Recovering a dropped caller event (F-T-014-101)

The M1 queue can drop a job without closing a socket (`delivery.ts:67–70`).
**Server contract.** Authenticated `GET /v1/calls/:callId` returns the current
participant projection after expiry checks, independently of socket delivery.
For the originating caller, a matching accepted GET supplies the same server
acceptance evidence as `call.accepted`. It can precede room readiness. Keep
the token checks and bounded retries for transient provisioning failures.
No event replay, new endpoint or caller marker is needed.

**Controller responsibility.** Follow T-015's draft
`apps/mobile/docs/call-lifecycle.md`. Its controller owns bounded polling in
`outgoingRinging` and `accepting`, even on an open socket in the foreground.
Start the timer on state entry. The proposed interval is two seconds after
entry and after each settled read, including transient failures. Coalesce
timer, socket and foreground triggers with at most one read in flight.
Bound each request and the entire loop by the original ring deadline.

Capture the session generation, slot `gen` and `callId` in both timer and GET.
Check them, role, state and deadline before dispatch and after each await.
Validate ID, ordered participants and friendship. Discard superseded reads.
Cancel the timer and abort the GET on any state exit or teardown. Ignore
late completions. Terminal state wins. Only the current originating outgoing
slot can advance to joining once on matching server acceptance. Capture
still requires a connected room and the transition to `active`. A callee
needs the separate positive ownership proof below.

### Backend transaction and retention

At the task base (`c42c6d3`), `services/backend/src/calls/routes.ts` returns the accepted
row to **any** callee session retrying accept. A3 needs a change to that branch.
`viewer()` also discards session information. In the calls slice use the existing bearer
parsing rule and `authenticate` from `auth/routes.ts` to retain the authenticated
`accountId` and `tokenHash` for this request. Never trust a supplied session selector.

1. Add a nullable, server-only `calls.accept_session_digest`. Compute SHA-256 over an
   unambiguous encoding of a fixed accept domain, call ID and authenticated token hash.
   Store only that call-scoped digest. No raw credential, reusable session hash or
   client key on the call. Compare only for the authenticated callee.
2. Keep `lockCall`, account and participant checks, `expireCall` and role checks before
   replay. For a live ring keep warm-up, ring eligibility and the deadline predicate in
   the final UPDATE. Set state, acceptance time and digest in that same UPDATE.
   Rollback leaves no winner. Concurrent accepts serialize on the existing locks.
3. For a still-accepted call, matching digest means success through the normal room
   preparation path, even past the original ring deadline. Preserve the first timestamp,
   winner and provisioning fences. A pending room can still yield a retryable 503.
   Never create a second logical room or repeat acceptance side effects. A different
   or missing digest yields `409 conflict` before room work. A caller cannot accept.
   Terminal states take precedence over retries and never reopen.
4. Keep the digest through provisioning failures, process restarts and reconnects.
   Clear it atomically on every exit from accepted, including end, block, loss of
   eligibility and duration expiry. Enforce this on state change in the database so
   alternate writers cannot retain it. Retention lasts through the accepted row's
   transition to terminal, which can lag the deadline during downtime. No history
   table. Session expiry prevents authentication and never transfers ownership.
   Existing accepted rows have no known winner. Never assign one by retry or read.

The bit says who accepted. Room readiness and media authorization remain separate.
Keep fresh `roomTokenEligibility` and the existing deadline and cleanup checks.
Today `rooms/routes.ts` authorizes by account, so A5 alone protects cooperating apps.
To enforce the same restriction against direct token requests, recommend a separate
rooms slice after backend A. Check the callee digest on every mint including repair
retries, refuse a mismatch or unknown winner with generic 403, and leave caller
eligibility unchanged. Drain legacy accepted calls before enforcing it. This adds no
session data to LiveKit and cannot revoke issued tokens (D-004).

### Mobile reconciliation

Bind this to [T-015's controller](../../../tasks/T-015.md). Keep the pending intent
in memory from the tap, scoped to the signed-in session generation, slot generation,
call ID, friendship and ordered participants. Check them and current state at every
async completion. Never restore a tap from a push, a stored call or the boolean.

- **Lost reply (T-010, F-T-014-103).** While local intent is live, stay in
  `accepting` on any ambiguous failure, including timeout, transport loss
  and HTTP 5xx. Room preparation can return 500 or 503 after accept commits.
  Request an immediate coalesced GET. If still ringing, continue bounded
  reconciliation while intent is live. Do not automatically resend accept.
  The server handles duplicate submissions idempotently. A matching
  accepted reply or GET with `true` consumes the pending intent once and moves to
  joining. Coalesce concurrent confirmations. If the room is still being prepared,
  retry transient token failures with bounded backoff and recheck state. Only enable
  capture with permission and a current live media path under the controller's mic
  and mute rules. Never duplicate a join or unmute on a refresh.
- **Other callee.** A 409 on accept prompts GET. Accepted with `false` means
  answered elsewhere, including when both tapped. Stop ringing, request no token,
  never start capture and never end the winner's call. Missing proof, invalid
  replies or mismatched participants cannot authorize joining. An accepted call
  without local intent cannot start media even with `true` after a cold restart.
- **Hints and recovery.** On the callee a matching `call.accepted` triggers REST reconciliation.
  It neither proves ownership nor cancels a pending local accept. Resync known
  calls over REST on connect, reconnect and foreground even without a hint.
  Ignore stale ringing snapshots after advancement. The originating caller
  follows the polling and event rules above and ignores the callee bit.
  Other caller sessions never autojoin.
- **Teardown wins.** Keep the local expiry timer while accepting. Close, expiry,
  block, terminal state, sign-out or 401 invalidates pending work and stops local
  media immediately. A late success cannot restore it. For a locally abandoned
  accept, compensate with end only for the original matching call with positive
  ownership proof and a still-authorized session. Never let a duplicate completion
  end an already joined call. Discard late tokens and stop late tracks.

## B. Protect the value the user edited

T-028 orders observations. It cannot prevent this history. Both devices read r7
with quiet hours enabled. One disables quiet hours at r8. The other changes
`receiveCalls` using its r7 copy and restores the old window at r9. Every client
can correctly converge on r9 and still lose the disable.

A field-level patch would preserve disjoint edits if each writer sent only its
intent, treating a window or `null` as one field. Two edits of that window still
collide, including a time adjustment racing a disable. Detecting those collisions
needs another precondition. Prefer one conditional whole-object PUT. It rejects
some disjoint edits too, in exchange for protecting both fields with one comparison.

### Wire and commit

Follow [T-026 sections 4–7](revision-design.md) with the T-028 slice 1 names
(PR #70). `CallSettingsUpdate` is the strict PUT body with just `receiveCalls` and
`quietHours`. `CallSettings` stays revision-free. `CallSettingsState` adds optional
`revision` during expansion for GET and PUT replies and `call_settings.updated`.
Use T-028's plain per-account settings counter in all cases. Receipt-confirmed
consent (D-106) stays outside T-014.

- Return a strong ETag on settings GET, for example `"7"` at revision 7. Keep one
  stable JSON representation per revision for this resource. Use private, no-store
  responses. The client can format the tag from the confirmed revision, including
  one learned from a PUT reply or own-account event. A body `expectedRevision`
  would require changing the strict update type and separating it from state.
  A header preserves that split.
- For `PUT /v1/me/call-settings` require one `If-Match: "7"` style tag, canonical
  quoted positive decimal validated against T-028's revision range. Reject weak
  tags, wildcards, lists, duplicates and malformed values with 400
  `invalid_request`. After tightening, missing gives 428 `invalid_request`.
  Require a confirmed revision before writing. Never downgrade on error.
- In T-028's existing transaction, authenticate and validate, lock the active
  account and compare against its **locked** revision before even the no-op test.
  Mismatch gives **412 `conflict`**, no mutation, bump or event. On match use
  T-028 unchanged. Equal values return the current state. A change increments
  once and emits the own-account event after commit. No second counter.

### Conflict handling

Capture the confirmed snapshot and revision that the edit was based on. Keep
the user's changed fields and generations separately. Never pair an old body
with a newer tag just because an event arrived before dispatch. Serialize writes.

On 412, pause dispatch of edits based on that snapshot. Preserve the unsaved
intent and any newer edits. GET again and apply T-028 ordering across all
sources. Retry failed refreshes with backoff and keep the unsaved indication.
If the latest confirmed values already satisfy the intent, retire only those
generations. Otherwise show current settings and the unsaved differences.
Offer discard or explicit reapply of the selected edits over that displayed
snapshot with its tag. Recheck on another conflict. Never silently replay the
full stale body. Detached screens must surface the notice on return.

A timeout is ambiguous, unlike 412. Keep T-028 verification and ordering,
including resync on reconnect and foreground. Conditional writes prevent
stale replacements after a revision change. They cannot order a delayed write
against a later no-op that left the same revision (T-026 section 8).

### Automatic quiet-hours repair (F-T-014-102)

Save the local window, account, confirmed UTC window and settings revision
together from a confirmed explicit save. Discard legacy baselines without
a revision. Never infer their revision from matching minutes. Before any
automatic upload, require a fresh GET matching the account, exact UTC window
and saved revision, with no newer confirmed state or pending user edit.
Only then may `planQuietResync` compute the shift. Send the saved revision
in `If-Match` to close the race between that read and the PUT.

On 412, discard the baseline and queued repair immediately, then refresh.
Any intervening revision invalidates automatic repair even if only the
receive switch changed or the same window reappeared. Never rebase a repair
onto a newer tag. Require explicit user confirmation to establish a new
baseline. Only a matching successful repair reply still current for that
account and edit may advance its own baseline. On ambiguity suppress further
automatic writes and verify without assuming a matching value proves ownership.

### OQ-B for the human

1. Should M2 protect concurrent call-settings edits across devices?
   **(a) Recommended.** Keep Part B. Reject stale replacements and let the user
   resolve conflicting edits. This adds conflict UI and a migration for old
   writers. **(b)** Record T-028 ordering plus last-writer-wins as sufficient
   for M2 and defer Part B. This accepts that a stale save can turn quiet hours
   back on or undo a receive-calls change. Record the human decision before
   changing scope.

## Delivery and acceptance

One PR per slice, tests first for implementation, about 400 changed non-test
lines at most and one critical area per PR. Keep each head green. Run the
[T-014 checks and reviews](../../../tasks/T-014.md) for each slice.

**Contract order (F-T-014-104, D-103 and D-106).** Merge #70, then #76, then
T-028 contract slice 1c (consent offer and receipt in `consent.ts` and
`signaling.ts`), then T-014 Contract A (`calls.ts`, also after #61).
Serialize A tightening after its migration and before the Part B header
contract. Start B only if kept and once T-028 slices 1 and 2 are on main.
Check this order against the published decisions before cutting each shared PR.

1. **A expand, shared contract.** Orchestrator only, from main in the order above.
   Add the strict REST view with optional boolean on accepted only.
   A1 tests reject strings (including identifier-shaped strings), numbers,
   objects, null, unknown keys and marker injection into actions or events.
   Keep the existing time and participant refinements tested.
2. **A migrate, backend calls.** Add nullable storage first, then the atomic
   transition, replay guard and projection. Old strict clients reject extra
   keys. During coexistence send the new REST shape only on a fixed capability
   header `Call-View: 2`, independent of viewer or device. Enforce the winner
   check for both versions. Deploy the new server before enabling recovery.
   Drain pre-migration calls. A2/A3 DB tests drop the
   reply after commit, restart, GET as two sessions and race simultaneous
   accepts. Verify one winner, stable timestamp, same-session retry, loser 409,
   no duplicate provisioning or event, deadline handling and digest removal.
   Test old and new readers. Save live response fixtures for mobile.
3. **A migrate, mobile.** Integrate once the T-015 controller is available.
   Request the new view and parse the backend fixtures. A5 with fake clock,
   API and room must show exactly one mic publication on lost reply and zero
   token requests on the losing device. Exercise both event orders, no event,
   reconnect, foreground, logout, cold restart, stale generations, late success,
   expiry, mute and block. Test direct loser mint denial in the separate rooms
   PR if adopted.
4. **A tighten.** After old clients retire, make the projected view standard
   on the backend, then require the field on accepted REST calls in shared.
   Keep event shapes unchanged. Test that missing proof fails closed.
5. **B only if kept**, after T-028 slices 1 and 2 merge. Expand shared header
   parsing and formatting first. Then backend consent routes emit GET tags
   and enforce supplied conditions while temporarily accepting legacy writes.
   Migrate mobile on top of T-028 ordering, including automatic writers.
   Deploy backend support before enabling clients. Tighten in a backend PR
   requiring the header once old writers retire. Until then legacy writes
   can still overwrite. Keep the precondition check in any server rollback
   once clients rely on it. Test malformed and missing headers, stale no-op,
   simultaneous PUTs at one revision (one change, one 412, one event),
   same-field and disjoint conflicts, missed events, delayed replies, queued
   edits, reapply, discard and quiet-hours disable during automatic repair.

### Round 1 acceptance tests

Before implementing each affected slice, first commit a failing test adapted
from the corresponding saved reproduction in `ship/reports/review-artifacts/T-014/`.
Keep the original probes unchanged.

- **F-T-014-101 · `s0-r1-astra-drop.mjs`** (backend A and T-015 controller).
  Fill the queue, drop the acceptance at 3 s, then drain without reconnect
  or foreground changes. With a 60 s ring, return ringing then accepted
  from polling GETs. Assert exactly one caller join before expiry without
  another event, no capture before active, no polls after teardown and
  no join from a mismatched or late read after cancellation or slot replacement.
- **F-T-014-102 · `s0-r1-astra-quiet.mjs`** (mobile B). Remember 20:00–06:00
  at r7, miss disable at r8 and recreation of that window at r9. Reject the
  r7 shift with 412. After refresh assert no automatic retry, no r10 and no
  shift to 21:00–07:00. Repeat with r9 observed before dispatch and with
  legacy storage lacking a revision. Both send zero automatic PUTs.
- **F-T-014-103 · `s0-r1-astra-accept.mjs`** (backend and mobile A). Commit
  accept, fault the next room-preparation transaction to produce HTTP 500,
  settle the room in the background and drop the event. Assert immediate
  reconciliation and one join with live intent and positive proof. Another
  session, absent proof or expired intent must produce zero token requests.

**A4 across slices.** Run the same scripted call twice with fixed IDs, clock
and event IDs, swapping only the winning session. Compare serialized caller
replies, errors, event frames and push output byte for byte. Check the two
callee REST views differ only in the bit. Inspect actual serialized payloads,
decoded room grants, participant identities, names and metadata. Seed distinct
synthetic session, device and install canaries and grep captured outputs and
logs on success, failure and retry for the canaries, credentials, stored
hashes, digest and forbidden keys. Assert strict allowlists too. A leaked
extra boolean can reveal the winner without matching any identifier.
