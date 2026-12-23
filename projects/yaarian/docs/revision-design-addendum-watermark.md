# T-028 · Receipt-confirmed consent revisions

**Design of record.** D-106 answers D-104(a). A viewer has received a consent projection when an
authenticated client returns its opaque receipt over REST. Only that confirmation assigns a revision.
This implements D-093's privacy goal and supersedes mark-on-send in [the original design](revision-design.md)
§§1, 3, 5–7. D-111 records approval of D-108(a) for exactly the mobile consent test changes below.
Start mobile consent work only after PR #80 merges or its interface is frozen. Keep the toggle
parked through the D-053 gate.

## Why confirmation has two steps

In PR #71 at `c71c45b`, consider a warmed viewer with mine on, mutual false (X at 3). The friend
enables (Y, mutual true), then silently revokes. Assume no push arrives. Mark Y before sending and
lose it, and the next read returns X at 5. The gap reveals a missed mutual period however late the
read arrives. Conversely, apply Y at 4 without marking it, lose the ACK, and X at 3 is discarded.
The mirror case, losing X during a brief withdrawal between two observations of Y, reveals a silent revoke.

A bare last-applied number cannot distinguish two outstanding values both claiming 4. Reserving 4 on
issue recreates the leak. Instead, send an unnumbered offer. The client retains it, posts the receipt
and pairs the successful response with that exact offer. A lost offer or POST before commit leaves X
at 3. A lost response after commit can lead to X at 5, but the viewer already received Y.

Receipt proves access to the payload, never screen display. The backend learns confirmation timing.
The watermark is shared across the viewer's own sessions. The friend gets no confirmation signal,
raw toggle or revoke event. Existing delivered mutual notifications still reveal re-enables (§1 fact 5).
M1 events and pushes remain best effort. Resync over REST on connect, reconnect and foreground.
Only current server eligibility authorizes calls, regardless of a confirmed historical snapshot.

## Contract slice 1c

The orchestrator owns `packages/shared/src`. Export each named schema below with its same-name inferred
type. Existing star exports suffice. These wire details implement D-106. They are separate from the
human's choice of protocol.

### consent.ts

```ts
export const CONSENT_RECEIPT_TTL_SECONDS = 60 as const
export const ConsentReceipt = z.string().length(346).regex(/^cr1_[A-Za-z0-9_-]{341}[AQgw]$/)

export const CallConsentOffer = z.strictObject({
  friendshipId: FriendshipId,
  mine: z.boolean(),
  mutual: z.boolean(),
  warmedUp: z.boolean(),
  receipt: ConsentReceipt,
})
  .refine(s => s.mine || !s.mutual)
  .refine(s => s.warmedUp || !s.mine)

export const CallConsentConfirm = z.strictObject({ receipt: ConsentReceipt })
export const CallConsentConfirmed = z.strictObject({ revision: ResourceRevision })
export const CallConsentConfirmErrorCode = z.enum([
  "bad_request", "invalid_request", "unauthorized", "not_found", "conflict",
  "receipt_expired", "rate_limited", "internal",
])
export const CallConsentConfirmError = z.strictObject({ error: CallConsentConfirmErrorCode })
```

- After `cr1_`, exactly 342 canonical unpadded base64url characters encode 256 opaque bytes. The final
  character restricts unused bits to zero. Use a fresh randomized, authenticated seal over a fixed-size
  padded record. Bind purpose/version, authenticated viewer account, immutable friendship ID, all three
  projected bits, private confirmation generation and absolute expiry. Never include the friend's raw
  bit, device or session data. Keep receipts out of URLs, logs, analytics, persistent app storage and pushes.
- Issue under the snapshot locks. Expire at issue + 60 seconds, including queue time. Check server time
  **after** taking confirm locks. At equality it is expired. Clients treat receipts as opaque. No refresh
  on retry. A single-instance M1 process may use a volatile seal key and invalidate outstanding receipts
  on restart. Persist confirmed state across restarts. A lost key requires fresh sync.
- Keep `CallConsentUpdate` exactly `z.strictObject({ friendshipId: FriendshipId, enabled: z.boolean() })`.
  Reuse `ResourceRevision` (positive safe integer). Retain `CallConsentState` and `projectConsentState`
  for compatibility, correcting their documentation. Project without a revision before adding the receipt.
  Never derive an offer by extending the optional revision shape. No changes in `friends.ts`.
- PR #70 names stand. `CallSettingsUpdate` is the PUT body, `CallSettings` its revision-free alias and
  `CallSettingsState` the GET/PUT reply and `call_settings.updated.settings`. Settings keep their plain
  per-account counter and never use receipts.

### REST and signaling.ts

Let C be `/v2/friendships/:id/call-consent`. Authenticate as today. Use the path friendship and require
the PUT body ID to match. A receipt confers no authority by itself.

| Operation | Request | 200 response |
|---|---|---|
| GET C | No body | `CallConsentOffer` |
| PUT C | `CallConsentUpdate` | `CallConsentOffer` |
| POST C/confirm | `CallConsentConfirm` | `CallConsentConfirmed` for the submitted receipt only |

Use `CallConsentConfirmError` on confirm failures. Check active membership before disclosing receipt
validity. Use 401 `unauthorized` for invalid authentication, 400 `bad_request` for malformed HTTP/JSON,
400 `invalid_request` for schema violations and 404 `not_found` for absent, removed, blocked, unavailable
or non-member friendships. Return 409 `conflict` for a well-shaped but unauthentic, wrong-viewer,
wrong-friendship or unknown-key receipt. For a valid binding return 410 `receipt_expired` at or past
expiry, otherwise 409 `conflict` for replay or a superseded generation. Keep 429 `rate_limited` and
500 `internal`. Extend backend error allowlists and mobile parsing accordingly. Never echo inputs.
No confirmation response reports current consent. GET/PUT retain their existing eligibility errors.

Keep `/v1/events`. Offer exactly one version subprotocol plus the existing session token. Require the
selected version to match. Opt in using `yaarian.v2` instead of `yaarian.v1`. No client data frames.
Add `SIGNALING_PROTOCOL_VERSION_V2 = 2 as const` and `ServerEventV2` (schema and inferred type).
Build a second strict discriminated union using the same non-consent members with only `v` changed
to `z.literal(2)`. Replace the consent member entirely with

```ts
z.strictObject({
  v: z.literal(2), eventId: EventId, type: z.literal("consent.updated"), offer: CallConsentOffer,
})
```

Keep `ServerEvent`, `SIGNALING_PROTOCOL_VERSION`, `SERVER_EVENT_TYPES` and `ServerEventType` unchanged
for v1 apart from delivery comments. Serialize per negotiated socket, including mixed sessions.
Own PUT echoes, both warm-up events and the still-authorized friend mutual event carry the recipient's
offer on v2. Share the same receipt for the writer's PUT reply and its identical echo. Issue distinct
receipts for different viewers. Never broadcast a confirmation, put a revision on an offer or change push.

### Expand, migrate, tighten

1. Human merge order per D-106 is #70, #76, 1c, backend, mobile. In 1c add the parallel schemas and
   tests only. Require fresh independent reviews for the shared interface. Reject unknown fields, wrong
   refinements, unsafe revisions, receipt length ±1, wrong alphabet/prefix/padding or final bits, mixed
   versions, missing fields and any offer with `revision`. Test both unions exhaustively.
   Before enabling numbered settings replies or events, withdraw builds older than the #76 parser.
   Every supported build must use `CallSettingsState` for settings responses. Merging #76 alone
   does not upgrade installed builds. This prerequisite applies even to v1 consent clients.
2. Backend serves both versions. Legacy v1 consent GET/PUT and `consent.updated.state` remain unnumbered
   projections with no receipt and no mark. Existing clients continue hint handling. Keep the defaults
   of `connectEvents(options)` and `parseServerFrame(data)` on v1. They offer `yaarian.v1` and report
   `update_required` for v2 frames, preserving `misc.test.ts:166,215–216` under D-111. In production,
   opt the mobile session into v2 consent REST and a v2 socket entry point together. That entry point
   requires `yaarian.v2` on every connection and reconnect and uses a v2 parser with `ServerEventV2`.
   Reject mismatched versions and shapes. Never silently downgrade. Test backend fixtures through mobile.
3. After migration, require v2 for consent, retire legacy producers once old clients are withdrawn and
   tighten consumers. Replace §7's plan to require a consent revision on every state. It is required
   only on confirm success, from day one. Tighten `CallSettingsState.revision` separately as planned.
4. Serialize shared-contract PRs. Land 1c before T-014 contract A, then its interface changes one at
   a time against merged main. Schedule T-028 tightening after mobile and outside any open T-014
   contract change. If retained, T-014 B follows T-028 backend and settings tightening. Step 0 may
   proceed independently. No conditional settings writes in T-028.

## Backend slice 2 rework

**Use a new branch and PR.** Leave #71 read-only until 1c is in review. Close it with a linking comment
and preserve its branch and tests. Estimate 450–600 changed non-test lines across receipt handling and
persistence (150–200), REST and errors (90–120), versioned delivery and stale jobs (140–190), settings
and migration integration (70–90). This exceeds a narrow 400-line delta and changes the acceptance
model. Split settings/dual transport groundwork from consent issuance and confirmation if needed.
Keep each head green and do not advertise v2 until the full exchange works.

1. Persist one nullable last confirmed projection, revision and private generation per friendship side.
   Start unconfirmed even on migration. Seeding from current mutual would let a first read reveal an
   unseen migration snapshot. First confirm assigns 1. Use a fresh migration number, preserving existing
   data. Never wrap on overflow. Block/unfriend retire the resource and re-friending starts a new ID.
2. Capture projection and generation in the same snapshot under both account locks, in T-025 order.
   GET, PUT, warm-up and dispatch never advance the watermark. Keep an internal viewer write stamp
   that changes on own toggle transitions, even without confirmation. Capture it with the queued friend
   job. At dispatch recheck active membership, mutual, exact projection, viewer write stamp and
   per-socket authorization. Drop if any fails. **Generation equality is a confirmation check only.**
   If only the base changed, **mint a fresh receipt at dispatch** (D-116, F-T-028-1501): in the same
   dispatch transaction, after the checks above pass, issue the offer for the recipient on the
   generation read there, with a new expiry. Never silently drop a still-current projection and never
   deliver the receipt minted at queue time, because its POST would 409 and a 409 could date a delayed
   event before the viewer's own read (a timing hint about a silent revoke). The fresh receipt carries
   only the mutual projection the check just proved current, so it reveals nothing about the friend's
   toggle beyond what that projection shows. A projection that is no longer current gets no receipt.
   Confirm still returns 409 `conflict` (410 if expired) for a receipt on an older base, triggering the
   existing fresh GET and confirmation path. Bound lock waits, never await network ACKs under locks
   and never expose internal stamps on the wire.
3. Confirm atomically under the same locks. Check the receipt as above. On a matching base record the
   **offered** projection. Keep the revision on equality, otherwise add one after initialization.
   Rotate the generation on **every** success, including equality. Commit before replying. One of
   two competing offers wins. A newer equal X confirmed first invalidates an older Y even at the same
   number. Compare neither the current toggle nor the write stamp at confirmation. Rejecting because
   mutual ended would make confirmation a withdrawal probe. A historical confirmation never writes
   consent itself. Cost includes one POST and a locked write even for an equal confirmation.

### Required failing-first schedules

Port the saved T-028 probes read-only into tests with explicit queue fences, controlled locks and
real transport loss. Below, X at 3 is already confirmed. A read result means GET **and** successful
confirm. Inspect stored state before recovery so a read cannot repair a missing write.

| F-T-028 | Deterministic acceptance |
|---|---|
| 301 | Freeze the TCP proxy before enable, no push. Revoke, reconnect and recover X at 3, even after restart. |
| 302 | Mutate confirm to return success without persistence. Check the DB before the next read in 606. For stale delivery use the effective authorization mutant in 605. |
| 601 | Hold account acquisition, close the last viewer socket, release and drain. No advance before or after revoke. |
| 602 | Separately force CLOSING, over-limit buffer and corked transport before enable. No receipt returned by the viewer, no change to the stored pair or generation. |
| 603 | Gate the original mutual job, toggle viewer OFF then ON without confirming, drain. Only the two own echoes arrive in order. Never reissue the old friend job with a fresh base. |
| 604 | Use two distinct authenticated sessions of one viewer and both friends writing concurrently. Fence each stream separately, require own echoes, race confirms, then confirm fresh final reads on both sessions. Check equal final pairs, unique revision mapping and settings streams independently. |
| 605 | Gate dispatch, revoke before release, drain. No friend frame, no mark, next confirmed X still 3. Bypass both mutual and exact-projection checks through final send authorization, keeping session, membership and stamp checks. The unexpected frame must fail the test even without a confirm. Removing only the mutual check is equivalent here (903). |
| 606 | Receive Y, confirm 4 and inspect persistence, revoke before any GET, recover X at 5. Repeat losing the POST before commit (X at 3), then losing only its response (X at 5). |
| 607 | Abort a real GET and observe HTTP close before releasing account locks. Enable only after close, drain, revoke. First recovery still confirms X at 3. Repeat with response lost after snapshot. |
| 901 | Hold a GET offer of X at generation 7. Friend enables, queuing Y at 7. Confirm X at 3, rotating to 8. Release Y on a healthy socket before expiry. Assert a receipt freshly minted at dispatch (not the queued one) arrives and its POST returns 200 directly, Y at 4, with no 409 and no extra GET (D-116). A replay of it then returns 409. No push, reconnect, foreground or further toggle. If the friend revokes before release, no frame and no receipt are produced. |

Port `ship/reports/review-artifacts/T-028/d-astra-model.py 901` as a failing-first backend schedule.
The old dispatch gate strands the viewer at X at 3. The model's `race(False)` control gives the
required recovery (the 901 fix first delivered the original receipt, which stalls on a 409; D-116 mints
a fresh one at dispatch instead, so the recovery is a direct confirm). Use `mutation()` in the same model for the 605 control (F-T-028-903).

Also test lost PUT plus lost echo, warm-up on both sides, old and new clients together, multiple hidden
cycles in both directions, mine off, equal confirmations, forged/cross-viewer/replayed receipts, expiry
while blocked on locks, removal and fresh friendship. Verify reversal after a delayed historical ACK,
no confirmation event, no secret logs and no dependence on a socket. Port the §1 model with separate
offer, loss, confirm and reply steps. Compare histories with identical confirmed projections. Keep
migration, settings and fixture checks, including a later no-op migration and every prior column.

## Approved test-list change (D-108 (a), D-111)

D-111 approves exactly the replacements and additions listed below at `fa063bb` and nothing more.
This list supersedes D-092's list for the mobile consent slice only. Call settings are unaffected.
The adapted F-T-023-3/5/101 probes count as D-053's mandatory tests. Keep every unlisted assertion
unchanged and preserve D-092's safety checks. If any test outside the list must change, stop and
obtain a new human decision. Never widen the list.

Mobile consent work may be scheduled, but starts only after PR #80 merges or its interface is frozen.

### Behaviour the approved tests specify

Keep the offer paired with its own POST in the live scope. Deduplicate identical receipts, including
the PUT echo. Serialize confirmations per friendship with a timeout. Never apply on arrival alone.
Only a successful, matching confirmation with a higher revision replaces confirmed state. Equality
can verify a read. Never roll back on a late or lower reply. Keep previous confirmed state and local
intent while checking. Suppress the mutual note and call action while consent is unresolved.

A conflict, expiry, invalid reply or lost confirm requires a fresh GET and confirmation, with one
coalesced recovery per burst and bounded exponential backoff (1–30 s) on failure. A 404 retires
the resource. A 401 closes the scope. Only a confirmed read sent after the latest ambiguous write
can clear that uncertainty. Do not replay a successful PUT. Retire sent generations on settlement,
dispatch pending reversals immediately and never wait for a confirm, verification or five-second timer.
An unconfirmed cache cannot retire a reversal.

If a second distinct offer arrives during confirmation, retain it for its own POST. On conflict,
discard queued offers covered by the recovery read. If a newer offer crosses recovery, process it
afterwards. A timed-out POST can still commit, so ignore its late callback and resolve uncertainty
with the fresh read. Never pair a late confirmation with a different queued value.

A detached resource can finish its pending write, including its reply confirmation. Keep other detached
offers as a refresh obligation. Start no idle detached request, including a POST. On attach do one
fresh read if owed. A finishing scope accepts no events and starts no reads or confirmations. Preserve
the bounded write drain. A closed scope ignores callbacks.

### Exact H1 inventory

Paths below are under `apps/mobile/__tests__` at #59. Names identify the existing cases before renaming.
Compare against checked-in assertions, **not** the unimplemented §6 replacements. GET totals include the
initial load. POST counts below exclude its confirmation. Use a fake issuing distinct receipts from
realistic histories, with explicit POST outcomes. Unless held, confirmations complete on settle.
OFF means mine false, X and Y are as above. A successful fresh read includes confirmation.
Keep final outcomes, generation and safety checks unless an explicit replacement follows.

**`consentSync.test.ts`**

- “a consent.updated event between request and reply is not clobbered by that older reply” (115–120).
  Confirm Y first. The earlier PUT's X conflicts. Replace intermediate X with Y, keep checked, checking,
  note null, call disabled and two GETs. Confirm fresh Y before showing the mutual note.
- “an event that arrives during the reconcile read wins over that read” (146) and “a stale ON read that
  disagrees with the event is discarded as well: only the fresh read decides (F-T-018-302)” (164).
  Confirm event Y, reject the older read's receipt. Intermediate OFF becomes Y. Keep three GETs and
  checking through fresh Y.
- “an event alone confirms nothing: the server value, the note and the call action wait for a read
  (F-T-018-301)” (172–186). Keep pre-confirm OFF, checking, no note or call. Confirm Y, then conflict
  the old PUT and recover X as originally asserted. Add the intermediate confirmed Y assertion.
  A separate uncontested event below proves no GET is needed on success.

**`consentSyncD040Stronger.test.ts`** · “7 D-040 after an event, ambiguous PUT = %s, the fresh GET
disagrees with both hint and cache” (48, 52–56, both parameters). Keep OFF while POST is pending.
Confirm Y then conflict the earlier GET or PUT. Replace intermediate OFF/X with Y, keep checking and
the suppressed call UI. Keep both fresh reads and final X for ambiguous, OFF otherwise.

**`consentSyncRound1.test.ts`** · “8 after recovery, old verification backoff cannot delay a new hint”
(129). Four GETs become three. Confirm the new OFF offer immediately with one additional POST.

**`clientSync.acceptance.test.ts`**

- “A8 a delayed consent ON event never undoes a newer confirmed disable (F-T-018-3)” (188–189).
  With the original PUT receipt already confirmed, deduplicate its delayed echo. Keep OFF, two GETs
  become one, no extra POST. Test a distinct stale receipt separately.
- “F14a (F-T-018-14, D-040) OFF loaded, enable in flight, event ON+mutual, then reply ON not mutual:
  the event confirms nothing, the reply shows with 'checking', the GET decides” (621–628).
  Keep immediate OFF and checking. After Y confirms and X conflicts, intermediate X becomes Y.
  Keep checking, suppressed note/action, GET count two and final confirmed Y.
- “F14b (F-T-018-14, D-040) ambiguous enable, reconcile GET in flight, event ON+mutual, then that GET
  answers OFF: OFF is discarded, a third GET decides” (645). Confirm Y first. Replace intermediate OFF
  with Y, keep checking, three GETs and final Y after the stale receipt conflicts.
- “trace 1: a delayed matching echo of my own enable, after another session's disable, does not skip
  verification” (661–663). Confirm OFF even though equal. The old ON echo conflicts, its identical PUT
  reply is deduplicated. Keep two GETs, checking and final OFF. Add one conflict assertion.
- “trace 2: an ON hint starts a read; an OFF event equal to the cached OFF still invalidates that read”
  (673–679). Hold the ON POST, deliver OFF, make ON conflict against an already confirmed OFF from
  another session. Replace the initial second GET with one pending POST, the stale GET answer with
  conflict and three GETs with two. Keep OFF and checking until fresh OFF. Also test a delayed ON
  success after a higher OFF in a separate schedule.
- R2 “case 1, control (1dc3f57 stamps): a sequence check keeps the refresh's newer value” (725),
  “case 2, F12: under rule 3 as written the initial GET finishing last is discarded” (730–731) and
  “case 6, F14 (D-040, F-T-018-304): M4 is reconciled in the design; the two replaced assertions and
  F14a-b exercise the before and after states” (752–761). Replace old rule and source quotations with
  the matched-confirmation, stale-base conflict, fresh-read and pre-confirm M4 assertions. Preserve
  the control results, mutant discrimination and both D-040 references.

**`sessionScope.test.ts`** · “8 an owned consent resource with a write in flight and no view still holds
a consent.updated hint” (104–105). Keep one GET detached, confirm the pending PUT's X, defer event work,
then two GETs total and X checking on attach. Add confirmed fresh Y and no detached event POST.

**`s2AstraGuards.test.ts`** · “307 401 during drain drops a pending OFF even when a held hint prevents
retireSatisfied” (23). Keep checking true with the POST held. Keep one PUT and closed scope after 401.
Add no application or further request from the late confirmation.

**`resource.test.ts`** · “a verification read that never answers holds a pending write for 5 s only; the
late answer is discarded and one fresh read follows (consult choice 2)” (104–127). Use §6's generic
revision case. At first settlement one write becomes two. Remove the wait timer and third read.
Keep the ordered writes, two reads total and final verified value 2 with checking false.

**`delta.test.ts`** · Port the T-023 `s1-r2-astra` artifact into mobile tests, leaving the original intact.

- “3 OFF delivered during detached refresh must invalidate old mutual ON on attach” (38–39).
  Keep OFF checking, no call, three GETs on attach. No detached POST for the stale read. Confirm fresh OFF.
- “5 a discarded verification must not renew the 5 second disable deadline” (58, 61).
  Hold the event POST instead of resolving GET 2. Assert the single disable at 0 ms and again at 5 s.
- “6 conflicting bursts coalesce into one follow-up” (68–75). Hold one POST, force conflict, coalesce
  the burst. Replace GET totals 2/3/3 with 1/2/2. Confirm fresh OFF and keep checking false.
- “detached write retains OFF despite matching ON echo” (88–89). Keep checking and two GETs on attach.
  Deduplicate the PUT echo and recover fresh OFF. No idle detached confirmation.
- “detaching retains live retry across early reattach” (94–95, 100, 102). Fail the event POST then
  the recovery GET. Keep two GETs through 999 ms and three at 1 s after reattach.
- “idle detached explicit load starts no request” (105–109). Keep one GET, add zero new POSTs until attach.
- “8 stale rejected verification after accepted refresh cannot delay OFF” (116–121). Replace the old
  hint read with a timed-out POST. Confirm the explicit refresh, ignore late rejection, confirm OFF
  immediately. Four GETs become two.
- “5 timeout requires one fresh read even if reply matches the hint” (129–135). Hold the OFF confirmation.
  Keep the single disable, now immediate. Expire the pending receipt and coalesce recovery. Three GETs
  become two. Confirm fresh OFF. Never retire the disable from the unconfirmed offer.
- “5 a late answer distinct from cache is discarded, one fresh GET follows” (160, 164, 167).
  At 4999 ms expect both PUTs, not just ON. Keep both at 5 s, three GETs, OFF checking after the stale
  answer and OFF verified after the fresh answer. Both writes failed ambiguously.

### Additional mobile tests required by option (a)

- `consentReceipts.test.ts` — “uncontested event waits for exactly one POST and no GET”, “GET and PUT
  offers wait for their own confirmations”, “same receipt echo confirms once in either order” and
  “two offers at one base cannot both apply”. Assert no mutual UI before success and enable it after Y.
- Same file — “lost POST before commit recovers X at 3”, “lost reply after commit recovers X at 5”,
  “delayed lower success loses to higher OFF”, “equal OFF invalidates old ON”, “distinct stale echo
  conflicts”, “expiry and conflict coalesce”, “failed recovery backs off” and “successful PUT is never
  retried for confirmation loss”. Kill the apply-on-offer mutant in 302/606.
- Same file — “two sessions converge after one conflict”, “pending OFF bypasses a hung POST”, “detached
  offers resync once on attach”, “401 closes, 404 retires, late callbacks stay inert” and “reconnect
  and foreground recover dropped events”. Exercise restart with no stored receipts.
- `consentContract.test.ts` — “v2 fixtures round-trip through REST and socket”, “wrong version or
  revision-bearing offer fails closed”, “wrong friendship never confirms” and “errors parse strictly”.
  Assert exact paths, negotiated protocol, request keys and no receipt in URLs or logs.
  D-260 (later) replaces the second group: the app drops a `revision` on an offer and accepts the offer.

All other H1 exclusions stand. In particular retain delta “4 OFF pending at timeout is sent even when
it equals cache” and “3 ignored ON while detached can erase the queued OFF”, A2b, A3h, F12, F13,
all other M4 and sign-out checks. Fixture and timing harness adaptation alone authorizes no weakening.

## Follow-up record (D-116)

- F-T-028-1501 (MINOR, Opus review of #75): delivering the original stale-base receipt let a 409 date a
  delayed event before the viewer's own read. Fixed by minting a fresh receipt at dispatch for a
  still-current projection (D-116); the "never mint" rule above is lifted for that case only.
- F-T-028-1502: T-028 backend lands before T-014 Contract A, per D-112. The receipt and revision work
  does not depend on the accepting-session marker; the two touch different files and ship in either order.

## Rejected alternatives

D-104(b) heartbeat and post-lock checks can bound the age of evidence of liveness. They give no finite
bound on disclosure after one lost send. D-104(d) GET-only marking retains that leak on a lost response
(607) and requires hint reads. D-104(c) dropping consent revisions removes the number but reopens
D-053's detached ordering and disable starvation problems. D-106 chose confirmation over all three.
