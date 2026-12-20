# Client state sync (T-018 Phase 1 design)

Status: design for review, no implementation. Base: `agent/T-010-yaarian-screens` at 42ce539; the D-011 pass (3e5d4bf)
is taken into account. Sources: tasks/T-018.md, reviews T-010.4 (M2-M4), T-010.5 (1-6), T-010.6, T-018.1 (fix pass 1),
T-018.2 (fix pass 2, D-034), PROJECT.md "Accepted limitation: M1 delivery model". Acceptance tests: `__tests__/clientSync.acceptance.test.ts`.

## 1. One owner: the session scope

A `SessionScope` opens when a session becomes signed in and closes when it ends. It lives next to `AuthController` in
`AppRoot`, NOT in the `SignedInApp` tree (that unmounts when the state leaves `signedIn`). Per session it holds the
session-pinned `ApiClient` (`rootApi.forSession(token)`), the `EventBus` and socket, one `Resource` per synced object
(created lazily, kept until the scope closes), the `generation` and the refresh scheduler. Screens read with
`useSyncExternalStore(resource.subscribe, resource.getSnapshot)` and call `resource.intend(field, value)`. Unmounting
only unsubscribes; nothing a screen does cancels a mutation. Screens get a synced object only through
`scope.owned(key, create)`: one object per key until the scope closes, and none from a draining or closed scope. The
owned object, not the screen, subscribes to the scope's `EventBus`. Detaching a view stops notifications only: pending
entries, in-flight requests and owed reads still complete, and failed reads keep their backoff. A detached resource with
no pending entry and nothing in flight starts no new request until it is attached again or its scope closes.

## 2. Resource state and ordering

Each change produces a new immutable snapshot:

| Field | Meaning |
|---|---|
| `confirmed` | the last value the server stated in a reply or an accepted read; `null` before the first read |
| `desired` | pending intents PER FIELD: `field -> { value, gen }`; a key that is present holds its value even when it is `null` (quiet hours off) |
| `inFlight` | the one mutation sent: `{ fields: field -> gen, key, generation }`, or `null` |
| `epoch` | increases when a mutation starts and when it settles (the client-side revision) |
| `seq`, `appliedSeq` | every GET and PUT of the resource takes the next `seq` when it is SENT; `appliedSeq` is the `seq` of the request that produced `confirmed` (the read watermark) |
| `hints` | the distinct unverified event values since the last accepted read (a set, rule 4); never shown as a value, never used to retire an entry |
| `uncertain` | a write reply was lost or ambiguous; `confirmed` may be wrong until a read is accepted (section 4) |
| `notice` | the last refusal or failure as friendly text |

Rules:

1. **One mutation in flight per resource.** A new intent replaces only its own field's entry, with a new `gen`. When the
   in-flight request settles, all pending fields are sent together. Settings writes build the body from a fresh GET
   plus every pending field (`CallSettingsWriter`). (F-T-018-4: turning receive-calls OFF and then editing quiet hours
   while an older save is in flight sends both.)
2. **Settle retires by generation.** A success or a refusal retires only the entries whose `gen` equals the one sent;
   a newer entry for the same field, or any other field, stays and is sent next. A refusal (a known 4xx code such as
   `not_warmed_up`) is certain: `confirmed` is unchanged and the notice is shown.
3. **Replies are ordered by sequence; a read never crosses a write.** A reply (read or write) is applied only if its
   `seq` is greater than `appliedSeq`; an older reply is discarded whatever order the replies arrive in (F-T-018-12:
   the initial load's GET that finishes after a socket-open refresh's GET is discarded). A read is also accepted only
   if nothing was in flight at its start and `epoch` is unchanged at its end; otherwise it is discarded and one fresh
   read is queued for after the write settles (F-T-018-2 / A3h: GET starts during the PUT, the PUT confirms ON, the GET
   returns OFF: ON is kept). A read the resource owes (verification after an ambiguous write, or a held hint) is sent
   before any pending write. The write waits for it at most `VERIFY_WAIT_MS` (5 s); after that, or when the read fails,
   the pending entries are sent, the late read is discarded by this rule, and one fresh read follows the write.
4. **Events are hints.** (Receipt-confirmed consent, section 10, replaces rules 3 and 4 for the v2 protocol; the text
   here is the v1 default.) Without a server revision (section 8), a live event is never written into `confirmed`.
   - Idle: an event equal to `confirmed` is dropped; a differing one is held as a hint and queues one coalesced read.
   - Hints are a set: every distinct event since the last accepted read is held. A reply stands in for a read only if it
     equals every held hint; otherwise one read is queued. An event equal to `confirmed` is dropped only when nothing is
     in flight, no read is outstanding, the resource is not uncertain and no hint is held; otherwise it is held too, and
     a read sent before the newest event is accepted only if it equals every held hint (F-T-018-303).
   - During a write: the event is held. When the write settles, a reply equal to the hint confirms it with no extra
     read (the reply confirms; the event only agreed); a differing reply is applied (rule 3) and a read is queued.
   - A read already in flight when a differing hint arrives may predate the change: it is accepted only if it equals
     the hint, otherwise discarded, and the queued read (sent after the hint) decides.
   - The hint is cleared by the next accepted read or a matching reply. (F-T-018-3 / A8: a delayed ON event after a
     confirmed disable leaves OFF and triggers a read.) Once contract need 2 lands, an event with a revision greater
     than the confirmed revision may be applied directly.
5. **Retire equal values only at idle dispatch (F-T-018-13).** A desired entry is compared with `confirmed` only when
   the resource is about to dispatch with nothing in flight, not uncertain and no hint held, so `confirmed` already
   holds the last reply and is not in doubt (an unverified cache never retires a newer intent: send the absolute value). While a write is queued or in flight no entry is compared with `confirmed`: a queued reversal is never
   dropped (confirmed OFF, send ON, intend OFF: the disable is sent after the ON reply; quiet hours `null`, send Q1,
   back to `null`: the `null` is sent).
6. **View** per field: the desired entry if present, else `confirmed`; a pending marker while any entry exists and a
   "checking" marker while `uncertain` or a `hint` is held.

Resources in M1:

| Resource | Key | Read | Write | Write meaning |
|---|---|---|---|---|
| consent | friendshipId | `GET /v1/friendships/:id/call-consent` | `PUT` same path `{friendshipId, enabled}` | absolute set, one field |
| call settings | singleton | `GET /v1/me/call-settings` | `PUT` full object built per rule 1 | absolute set, fields `receiveCalls`, `quietHours`; last-writer-wins across devices until T-014 |
| quiet window memory | accountId | secure store | secure store, only while the session is live | local side effect of a confirmed quiet-hours write; never written back into the resource (#4) |
| friendships, requests, messages | list | `GET /v1/friendships`, `/v1/friend-requests`, `/v1/friendships/:id/messages` | `POST`s | not idempotent (section 3) |

## 3. Mutations and idempotency keys

Each request gets a key from `expo-crypto` `randomUUID()` (already a dependency). Retries of the same request reuse it.
Until contract need 1 lands the key stays in memory (ordering and tests only).

- **Absolute-set PUTs** (consent, call settings) are safe to resend; the scope may resend pending fields after an
  ambiguous failure.
- **POSTs** (chat send, friend request and its actions, block, report) are never replayed automatically. After an
  ambiguous failure the chat draft is kept and the item is shown as "may not have been sent". The next read merges
  messages by id only; a message with the same text and author does NOT prove delivery (another device may have sent
  it, and the newest-200 window can omit the send), so the item stays unresolved until the user resends or dismisses
  it (F-T-018-11). Reports have no read endpoint, so an ambiguous report shows "may not have been sent; try again".

## 4. Uncertain state

- **Enters** on a write that ends in a network error, timeout, 5xx or malformed reply (`invalid_response`).
- **While uncertain**, `confirmed` is never used to decide that a desired entry is already satisfied: pending entries
  are always sent (the T-010.5 #2 bug: `desired === server.mine` against a stale cache).
- **Resolves ONLY by an accepted read** (rule 3) that started after the ambiguous write started (F-T-018-1). A
  successful reply to a newer write updates `confirmed` and retires its entries, but `uncertain` and "checking" stay.
- **A verification read fails or is discarded:** stay uncertain; send pending entries if any (absolute-set); retry the
  read with backoff (1 s doubling to 30 s) and on every refresh trigger. A settled write cancels the backoff timer and
  the verification read is sent at once. Only an accepted read resets the backoff delay. Every settle (success, refusal
  or ambiguous failure) retires the entries it sent, so without a new intent the write-and-read cycle never repeats
  faster than the backoff.

## 5. Refresh on reconnect and foreground

- **Triggers:** every socket `open` (including the first) and every `AppState` `change` to `active`.
- **What:** friendships; requests (both directions, even when the Requests tab is not mounted); messages of the open
  chat (merged by id; the draft is untouched); consent for every friendship with a view, a pending entry or
  `uncertain`; call settings, followed by one quiet-hours resync (`QuietHoursSync.resync`).
- **Coalescing:** one refresh at a time; triggers during a run queue exactly one follow-up. Refresh reads obey rule 3:
  the initial load and every refresh read take a `seq`, so their replies may arrive in any order (F-T-018-12).

## 6. Session generation, sign-out drain and storage lifecycle

- `generation` increases when a scope opens, starts draining and closes. Every async completion goes through
  `scope.guard(generation, apply)`.
- **User sign-out** (`AuthController.signOut`, `signingOut` state):
  1. The token stops counting at once; the scope enters `draining`: no new intents, no refresh, socket closed, and
     results are no longer published to views.
  2. Storage cleanup starts at once (`SessionStore.clear`, durable cleanup intent first).
  3. In parallel, the drain lets each absolute-set resource's queue keep advancing on the session-pinned client: the
     in-flight request is awaited (never resent), then the pending entries are sent once. Local erase and the drain's
     sends are NOT ordered against each other (the pinned client holds the token in memory) (F-T-018-5). POSTs are
     not sent. A 401 during the drain ends it at once and drops what is left. The scope's pinned client reports a 401 to
     the scope before the reply reaches the resource, so the scope closes before any further pending entry is sent.
  4. The scope closes when the drain finishes or after `SIGN_OUT_DRAIN_MS` (5 s); later completions are dropped by the
     guard and start nothing. Registration is shown only after cleanup AND drain settle; a cleanup failure keeps the
     warning with retry.
- **A 401** outside sign-out closes the scope with no drain: the token is dead, pending entries are dropped.
- **Restart guarantee (narrowed, F-T-018-6):** a restart never restores the account ONCE the cleanup intent is durable.
  The intent is best effort and queues behind earlier saves; a restart before it lands may restore the account (a
  known window, tested only from the durable point). Replays keep the D-011 owner check.
- **Cleanup record (F-T-010-6, F-T-010-7, D-024):** a cleanup never replaces an unfinished record; it merges into it. The
  record lists the ended session tokens that may still be on disk (the ending one, plus the stored one if the old record
  covered it) and every ended account whose quiet window may remain (never the live account). Clear and replay apply it
  with one routine: the shared session key is erased when the ending session is live, and otherwise only while it holds a
  listed token or cannot be parsed; every listed quiet window is deleted before the record is. A record without owner
  fields (from an earlier build) keeps its meaning: `sessionKey: false` never touches the session key; `sessionKey: true`
  erases whatever is stored. An ending session whose token is unknown (start over with an unreadable store) leaves no
  owner. A record that cannot be read is retried once; if it still cannot be, the new record erases whatever is stored (the
  older quiet windows it listed are then unknown), and while another session is live the cleanup fails and is retried. In that case the stored token, when it can be read, is
  listed as owner (F-T-023-401), and a record that still has no owner is pinned to the token stored at the time by the next
  save, before the new session is written; a record that cannot be read at that point fails the save (the user is told).
  A later cleanup while the stored token is still unreadable keeps such a record owner-less instead of narrowing it to
  its own ending token (F-T-023-601).
- **Start over with unreadable storage:** `clear(null)` attempts a best-effort identity read and deletes the key even
  if that read fails (T-010.5 #5).
- **Save status (F-T-018-8):** `AuthController` tracks the registration save as pending, saved or failed per generation.
  Signed in without a persisted token is allowed only while the storage notice shows (pending or failed) on every
  signed-in screen, including profile setup and chat. The scope only reads this status. While the save is pending the
  notice says the sign-in is still being saved; only a failed save says it could not be saved.
- **D-024 (deferred to slice 2, done there):** F-T-010-6 (a rejected account revived by a replaced cleanup record) and
  F-T-010-7 (a legacy quiet-only record erasing the shared session) are fixed by the cleanup record above, with the
  reviewer's reproductions (`variants.test.ts -t 'revive rejected'` and the legacy case) as acceptance tests A5e-A5f.
- Known limit: an app kill during the drain loses unsent entries (memory only); the server keeps its value.

## 7. Acceptance tests

`stillBroken(...)` wraps ONLY the final invariant of a reviewer scenario reproduced against current code: the setup
and its prerequisites run as ordinary assertions, and the wrapper passes only if the invariant fails as a Jest assertion
(an unrelated exception fails the test, F-T-018-10). Phase 2 removes the wrapper in the slice named. `it.todo` =
specified here and written as a real test in that slice. Plain `it` = already holds and must stay green.

| ID | Scenario | Source | Now | Slice |
|---|---|---|---|---|
| A1 | pending disable survives leaving chat | T-010.5 #1 | stillBroken | 1 |
| A2 | ambiguous enable + failed verification GET: the disable is still sent | T-010.5 #2 | stillBroken | 1 |
| A2b | after A2 the disable succeeds: still "checking" until an accepted GET | F-T-018-1 | todo | 1 |
| A3a, A3b | socket open (each one) / foreground re-reads friendships, counted from just before the trigger | T-010.5 #3, F-T-018-9 | stillBroken | 3 |
| A3c-g | requests, open-chat messages, consent, call settings + quiet resync re-read; triggers coalesce | T-010.5 #3, T-010.4 M2 | todo | 3; A3f also 4 |
| A3h | GET started during a PUT never replaces its confirmation | F-T-018-2 | holds (ConsentSync) | 1 keeps it |
| A4 | delayed quiet-window save does not revert receive-calls | T-010.5 #4 | stillBroken | 4 |
| A4b | receive-calls OFF + quiet edit during an older save: both reach the server | F-T-018-4 | todo | 4 |
| A4c | an older request refused: newer entries are still sent | F-T-018-4 | todo | 1 |
| A5a-c | start over with unreadable storage; failed-save notice on setup, loading, chat; sign-out success, failed delete + retry, restart after the intent is durable | T-010.5 #5-6, T-010.6, F-T-018-6 | green: `sessionLifecycle`, `signOutPersistence` 1a/1c/1b | kept |
| A5d | registration save pending: signed in shows the notice; saved clears it | F-T-018-8 | todo | 2 |
| A5e-f | D-024 deferrals F-T-010-6, F-T-010-7 | T-010.9 | todo | 2 if deferred |
| A6a-d | closed scope; drain order (disable once, after the enable, not ordered against erase); drain bound; 401 inside and outside the drain | section 6, F-T-018-5 | todo | 2 |
| A6e | quiet save confirmed after sign-out writes nothing | T-010.4 M3 | todo | 4 |
| A7a | ambiguous chat send: draft kept; unresolved whether or not a same-text message appears | section 3, F-T-018-11 | todo | 5 |
| A8 | delayed consent ON event after a confirmed disable: OFF kept, a read is queued | F-T-018-3 | stillBroken | 1 |
| F12 | initial GET (mutual false) finishes after a refresh GET (mutual true): true stays | F-T-018-12 | holds (ConsentSync) | 1 keeps it |
| F13a | confirmed OFF, send ON, intend OFF before the reply: the disable is still sent | F-T-018-13 | holds (ConsentSync) | 1 keeps it |
| F13b | quiet hours `null`, send Q1, set back to `null` before the reply: the `null` is still sent | F-T-018-13 | todo | 4 |
| F14a-b | the M4 sequences below under hint-only events | F-T-018-14 | todo, after OQ-1/OQ-2 | 1 |
| R2 | the reviewer's six design traces (`r2-design.test.cjs`) adapted to rules 3-5 | F-T-018-12..14 | green | kept |

**M4 under hint-only events (F-T-018-14).** For `consentSync.test.ts:107-119` (OFF loaded, enable sent, event ON +
mutual, then the older reply ON, not mutual):

1. Before the verifying GET answers, `confirmed` is the reply (ON, not mutual): the toggle shows ON with "checking"
   (a hint is held); the event's `mutual` is not shown. After the GET answers (ON, mutual), `confirmed` is the GET
   value, the note reads "you can both call" and "checking" clears.
2. A matching event during a write (lines 121-129) skips the extra GET without confirming from the event: the reply
   confirms (rule 4). That test holds unchanged, as do lines 144-153 (the event equals `confirmed`) and
   `behaviour.test.ts:221-234` (its GET answers at once, so the note appears after the verifying read).
3. Stale replies stay rejected by the watermark and the write-overlap check (rule 3: A3h, F12) and by the hint check
   (rule 4: A8, and a reconcile read that predates a differing event).

Open questions for the orchestrator. The M4 tests are NOT edited here and need a recorded disposition before slice 1
ports them:

- **OQ-1** `consentSync.test.ts:114` `expect(t.sync.getSnapshot().server).toEqual(state(true, true))` cannot hold:
  nothing has confirmed `mutual` before the GET at line 116. Proposed replacement:
  `expect(t.sync.getSnapshot().server).toEqual(state(true, false)); // the reply confirms; the event only queued the read`.
  Lines 115-118 stay as they are.
- **OQ-2** `consentSync.test.ts:141` (same assertion after an older reconcile read, with no read after the event)
  cannot hold. Proposed replacement for line 141: `expect(t.api.getCallConsent).toHaveBeenCalledTimes(3);`
  `expect(t.sync.getSnapshot().server).toEqual(state(false));` `t.gets[2]!.answer.resolve(state(true, true));`
  `await tick();` `expect(t.sync.getSnapshot().server).toEqual(state(true, true));`
  (The line numbers are those of `consentSync.test.ts` before T-028 slice 3b moved it onto the receipt harness: OQ-1 is
  "a consent.updated event between request and reply is not clobbered by that older reply", OQ-2 is "an event that arrives
  during the reconcile read wins over that read". Their D-111 replacements are in the file now; the quotations above are
  kept because the R2 acceptance tests match them.)

Keep green, unchanged in meaning (they may be re-pointed, never weakened): T-010.4 M2 `quietHoursSync.test.ts`,
`behaviour.test.ts` "foreground resync"; M3 `sessionStore.test.ts`, `behaviour.test.ts` "storage across session
generations"; M4 `consentSync.test.ts`, `behaviour.test.ts` "consent switch"; T-010.5 #5-6 `sessionLifecycle.test.ts`;
F-T-010-1 `signOutPersistence.test.ts`; `chatDraft.test.ts`; F-T-010-3 `parkedModules.test.ts` import walk (slice 4
edits only the parked list); and from PR #9 at 3e5d4bf, D-011 F-T-010-4/-5 `cleanupOwnership.test.ts` and the
strengthened `signOutPersistence.test.ts` (F-T-018-7).

## 8. Contract needs (for the orchestrator; nothing here is assumed to exist)

1. **Idempotency key** on every non-idempotent POST (messages, friend requests and actions, blocks, reports): header
   `Idempotency-Key: <uuid>`, deduplicated per account for at least 24 h, replay returns the first result; plus a
   client correlation id echoed on messages, so section 3 can resolve an ambiguous send.
2. **Resource revision** on `CallConsentState` and `CallSettings` replies and on `consent.updated` events: a
   per-resource monotonic integer. Lets events apply directly (rule 4) and orders replies by server time.
3. **Conditional or field-level CallSettings writes** (`If-Match: <revision>` or PATCH): already T-014.
4. **A settings event** (`call_settings.updated`) so another device's change reaches an open Settings screen.

## 9. Phase 2 slices (each about 400 changed lines or less, excluding tests; in order)

1. `sync/resource.ts`: the per-field resource state machine (sections 2 and 4); port `ConsentSync` onto it. Flips
   A1, A2, A8; adds A2b, A4c, F14a-b; keeps A3h, F12, F13a and M4 (as disposed for OQ-1/OQ-2).
2. `sync/sessionScope.ts`: scope ownership in `AppRoot`, generation guard, draining state, sign-out drain beside
   `clear`, registration save status. Adds A5d, A6a-d (and A5e-f if D-024 defers). Needs PR #9 merged first.
3. Refresh scheduler: socket `open` and `AppState` triggers, coalescing, friendships, requests, open-chat messages,
   consent, and the call-settings trigger. Flips A3a, A3b; adds A3c-e, A3f (trigger), A3g.
4. Call settings as a resource; quiet-window memory as a side effect; re-enable the consent toggle and Settings UI
   and update the parked list. Flips A4; adds A3f (resource), A4b, A6e, F13b.
5. Chat send status ("may not have been sent", no replay). Adds A7a. POST retries wait for contract need 1.

Not in T-018: cross-device CallSettings conflicts (T-014); durable outbox and cursor replay (T-017); calls (T-015).

## 10. Receipt-confirmed consent (T-028 slice 3, D-106, D-111)

The v2 protocol is an explicit opt-in (`SessionScope` option `consentProtocol: 2`, the v2 socket subprotocol
`yaarian.v2`, `/v2/friendships/:id/call-consent`). The v1 default keeps rules 3 and 4 as written. Receipts are held in
memory only: never stored persistently, never in a URL or a log line, and nothing depends on a receipt's identity
across a dispatch (D-116).

1. **An offer is not a state.** A GET reply, a PUT reply and a live event are each an offer
   (`CallConsentOffer`: the projection plus a receipt). Rule: an offer is never written into `confirmed` before its own
   successful confirmation (`POST .../confirm`, which answers a revision). Offers are confirmed one at a time per
   friendship, in order of arrival; an identical receipt (the PUT reply and its echo, in either order) is confirmed once.
2. **Revision orders everything.** A confirmation is applied only if its revision is greater than the confirmed
   revision. An equal revision can verify a read; a lower or late one never rolls anything back.
3. **Reads are confirmed too.** Rule: the initial load and every refresh read are confirmed by their own POST, and the value
   applied is the confirmed one. Rule: a read whose receipt names a stale base conflicts and one fresh read decides: a 409
   `conflict` or a 410 `receipt_expired` (another confirmation overtook the receipt) owes one coalesced fresh confirmed
   read, repeated at once at most three times in a row (`SUPERSEDED_LIMIT` 3): the failed read only marks the doubt, and
   its own failure handling decides when the next read starts, so a read whose confirmation conflicts every time runs
   the refresh and three immediate repeats (four reads), then waits 1 s, and backs off 1 s doubling to 30 s on every
   further conflict until a read is verified. Any other failure (including a lost POST or its timeout) backs off 1 s
   doubling to 30 s at once, with no other read in between (F-T-028-1808; pinned by `consentReceipts.test.ts`).
4. **Events.** Rule: an uncontested event needs exactly one POST and no read. A conflicting one is settled by the one fresh
   read. Before the fresh read is confirmed, `confirmed` is the last confirmed value; the mutual note and the call action
   are not shown while any offer or recovery is unresolved ("checking").
5. **A write never waits.** The PUT goes out as soon as nothing is in flight, and a turn-off is never held for a read,
   a confirmation or a timer. Only an enable is held while an offer from elsewhere is being confirmed, so an enable never
   rides on a state that is about to change. A newer equal intent is retired against the unconfirmed PUT reply only when
   there is no doubt and no foreign offer is unresolved.
6. **Detached and closing.** A resource with no view starts no idle request (D-053): a detached event becomes a refresh
   owed until a view returns (no POST), and a detached read answer is abandoned. Offers already queued behind another
   POST when the view detaches are released the same way (all but my own PUT replies: one owed read, done on attach, no
   POST; F-T-028-1701). The confirmation of my own PUT reply still proceeds. A draining or closed scope accepts no event and starts no read or confirmation. A 404 retires the
   resource; a 401 closes the scope.
7. **Refresh triggers.** A socket re-open after a drop and a return to the foreground call `scope.resync()`: each
   attached consent re-reads, each detached one owes the read.

## 11. Ordering rule for receipt-confirmed consent (D-126, D-130, D-136)

Proposal for review before #95/#94 resume. This section supersedes conflicting consent rules above. CallSettings
is unchanged. A read cannot prove an earlier PUT has stopped. Fence writes in the same transaction as consent.

### 11.1 Three independent orders

**S1/S2 (D-106).** Equal revisions mean equal confirmed projections. Only successful confirmation rotates
generation. A pre-PUT OFF snapshot can confirm after ON at a higher revision (1821). Revision orders C, GET
send order controls verification, and durable write order decides mine. Callback order decides none (1822).

**W1 Scope (2041, 1981).** One random writer per installation, account, friendship and intact journal, even
with a shared login. Order taps by writeSeq. Across writers use observed history. Concurrent OFF beats ON.
D-130 (3) covers an enable lost to an unseen OFF. **1982 pending D-137** goes further. An unserved OFF can
commit 48 h after another writer's confirmed, announced ON. Keep that retry, even for restored installations.

**W2 Additive contract proposal (orchestrator, 2045).** Under `/v3/friendships/:id/call-consent`, use strict
objects. N = z.int().nonnegative(), P = z.int().positive(), U = z.uuidv4(). Retain all v2 projection refinements.
- PUT OrderedConsentUpdate extends CallConsentUpdate with `{writer:U, op:U, writeSeq:P, base:N, era:P}`.
  GET takes `Consent-Writer: U`. These random per-resource nonces carry no device data. Never echo or log them.
- OrderedConsentOffer adds `{era:P, ownVersion:N}` to CallConsentOffer. GET/PUT 200 = `{offer:OrderedConsentOffer,
  high:N}`. Event protocol `yaarian.v3` mirrors v2 with v:3 and the ordered offer only. Stamp recipient counters.
  POST /confirm retains v2 body and result. Separate receipt purpose/key per era and protocol. See W5 for TTL.
- PUT 409 = `{error:"conflict"|"not_warmed_up", reason:"duplicate"|"sequence"|"unseen"|"era"|"warmup",
  high:N, ownVersion:N, era:P}`. Only warmup uses not_warmed_up. Scope high to this writer, version to viewer.

**W3 Transaction (consent/routes.ts).** Precreate a row per (immutable friendship, account) holding ownVersion,
write_stamp and D-106 confirmed value/revision/generation migrated from friendships. Key writer rows by that
pair + writer with high and last_off initially zero. Start ownVersion at zero. Store decided op IDs per writer.
Retain until retirement across logout and restart. Use safe bigint counters. In change under W5 locks:
1. Validate session, active membership and matching path/body. Reject mismatched era, then decided op, then
   writeSeq ≤ high with respective 409 era, duplicate, sequence. Never compare OFF base. Set high = writeSeq.
2. ON with base > ownVersion or another writer's last_off > base gets 409 unseen. Unwarmed ON gets 409 warmup.
   Commit high and decided op alone on either refusal. No echo. Same-writer reversal uses sequence alone.
3. Otherwise record op, increment ownVersion even on no-op, stamp last_off on OFF, update consent membership
   and change-only write_stamp atomically. Echo the reply once after commit. Never rotate generation on PUT.

**W4 Restore (2043).** Before opening restored storage, fence old processes and sockets, drain transactions,
allocate a strictly larger era from a durable authority outside the backup and persist it. Refuse startup
without that barrier. Reset both sides OFF, clear fences, confirmations and pending deliveries, rotate receipt
keys and invalidate outstanding call eligibility before traffic. Never serve a restored ON. Reject all old
writes before effects. A higher authenticated era atomically invalidates C, known, queues, holds, timers and
old callbacks, resets counters and forces fresh verification. Drop old ON, require another tap. Carry only
the newest pending OFF into the new era with fresh writer/op. Ignore older envelopes. Scope R1-R5 to one era.
Bootstrap OFF with era 1, require GET before ON. Check the external era on startup and fence stale primaries.

**W5 Isolation and budgets (2044, 1963, 1984).** Replace activeFriendship's exclusive pair lock on consent
paths. In READ COMMITTED take compatible FOR SHARE on accounts in ID order then friendship, recheck safety
and session, then FOR UPDATE only on viewer row, then own writer. Hold through commit. Safety and call gates
retain exclusive account locks first. Read peer consent by MVCC without locking. No shared
row updates or upgrades, including confirm, receipt issuance and echo authorization. Compute warm-up from
snapshot, leave persistence to the independent worker. After commit serialize rising-edge checks separately,
recheck mutual and eligibility before friend event/push (also simultaneous ON). No friend job on OFF.
- Reserve independent per-viewer admission, pool capacity, rate and delivery queues including auth and echoes.
  No peer write can take a viewer slot. At ingress t budget 2 s including body, pool and auth. Release late
  pool grants. Cap statement/lock waits at 1.5/1 s and remaining budget per query. Abort at zero, recheck
  before mutation and COMMIT. Cancel and roll back or discard on expiry (503 internal). An uncertain COMMIT
  or 31 s pre-ingress delay is safe by W3. Client aborts at 10 s including body, rechecks on resume, settles once.
- Release **GET, PUT and confirm**, errors too, at t+2 s. Seal REST offers and own echoes with expiry t+60 s
  regardless of lock wait. Hold echo to release. Check confirm expiry under lock against its scheduled release
  (≥ expiry gives 410). D-116 eligible friend hints get fresh receipts at dispatch with 60 s TTL.
  Require the same status, release and expiry on the 2044 paired traces below. No shared delivery backpressure.

### 11.2 State per friendship

| Name | Meaning |
|---|---|
| `C` | confirmed projection and revision: the highest revision this session has applied |
| `Q` | confirmation queue: FIFO, one POST at a time; jobs `read`, `reply` (incl. a promoted echo), `event`; `unresolved` = jobs queued or active, `foreign` = `event` jobs |
| `seq`, `flying` | every GET takes the next `seq` when SENT; `flying` = reads sent and not completed |
| `applying` | reads that may still owe the application of a settled read confirmation (a set of `seq`) |
| `D` | doubt mark (a `seq`) or none: `C` may miss something that happened after it |
| `desired`, in flight | pending intents per field with `gen`; at most one PUT in flight |
| `ρ` | my reply record: value, receipt, `at` (the mark when the receipt's FIRST offer, echo or reply, arrived), or none |
| `seen` | receipts of offers received since the current PUT was dispatched (R8) |
| `retry` | unresolved immutable W2 PUT body awaiting another attempt, or none |
| `known` | maximum ownVersion received for this account and friendship, initially zero |

### 11.3 Invariants

- **R1 Revision only.** `C` changes only through a successful confirmation, only to a strictly higher revision. A GET
  answer, a PUT reply or an event never writes `C`; completion order never decides it.
- **R2 (1822).** On read confirmation settlement add all flying reads to applying. Each leaves on its own
  completion. Apply event and reply confirmations in their settlement step.
- **R3 (1901).** Only a read sent with seq > D whose own confirmation succeeds clears doubt and resets
  read backoff and the superseded run.
- **R4 Read failures (1901, 1924).** A GET lost with no offer is never a doubt source and changes nothing else: if it
  covered `D` (`seq > D`) it starts the backoff (1 s doubling to 30 s), whatever its `verifying` flag, and `D` stays;
  otherwise (a `load` with no doubt) it sets only the load notice. In the 1822 schedules the lost G2 therefore leaves G1
  to verify: published `[2]`, `checking` false. A read whose offer arrived but whose confirmation failed marks doubt
  at its own start; a 409 or 410 repeats it at once up to `SUPERSEDED_LIMIT` (3), then backs off.
- **R5 Doubt sources (complete list).** `D := max(D, mark)` on: a `resync` trigger (mark at the trigger, before its
  read: events may have been missed; a coalesced queued resync read counts as covering, so no extra GET); an ambiguous
  PUT or write conflict (mark now); a failed, expired, timed-out or lost confirmation of an event or reply (mark = the receipt's
  first arrival, also for a promoted echo); a read's failed confirmation (R4); an event or read abandoned while
  detached (mark now). Before publishing idle, if the latest applied confirmation snapshot trails known,
  mark now and verify. Track its ownVersion even on equal revision, separately from C. Ignore lower revisions.
- **R6 Display (1902, 1921).** `checking = D ≠ none ∨ unresolved > 0 ∨ applying ≠ ∅ ∨ retry ≠ none`.
  `ownPending` holds for desired, flight, retry or ρ. Show mine in that priority, else C.mine. Show the mutual
  note and Call only for confirmed mine, mutual and warmed with neither checking nor ownPending. Publish changes
  atomically, including handoff to a queued reversal. No optimistic mutual.
- **R7 Intents.** At flip freeze base = known, era, writer and fresh op, allocate increasing writeSeq above
  durable reservations and returned high. Take max known from valid ownVersion metadata, never offer bits.
  Keep newest queued tap. One active PUT. Send OFF on free slot even if already OFF, bypass all waits.
- **R8 Enables (1903, 1908).** Wait only for foreign jobs. Collapse a queued ON only against a successful ON
  reply ρ with D absent, no retry and only that receipt in seen since dispatch (M4). Otherwise send it.
  Never refresh base on dispatch, recovery or confirmation. A new tap after an observed OFF can enable again.
- **R9 Reply record.** `ρ` is set by a PUT reply whose receipt is not already settled (incl. a promoted echo), with `at`
  per 11.2. It is cleared ONLY by (a) its own confirmation's success, (b) a read with `seq > ρ.at` whose confirmation
  succeeded, or (c) the dispatch of my next PUT, even if that PUT's reply installs no record (1908). Never by `C`
  rising through another confirmation (S2), doubt or a failed write.
- **R10 Outcomes (2042).** Matching 200 retires its gen and promotes or queues per R9. Network, timeout,
  malformed success, 429, 5xx or unknown failure marks D now and retries the identical tuple after 1 s doubling
  to 30 s, also on reconnect. Neither elapsed time nor a read retires it. Newer taps supersede retry.
  Check W4 before any callback. On 409 ingest counters. Duplicate or unseen settles with verification, no rebase.
  Sequence means op never decided. Only for the latest tap in an intact journal, rotate writer/op, persist
  returned high+1 (1 if exhausted), preserve frozen base and retry immediately. Never remint superseded
  or restored stale taps. Mark D now for conflicts. Clean warmup or 400 rolls back with notice, no extra read.
  Preserve prior debt and flag 400 during recovery as unsynced until repaired.
- **R11 Detached (1904).** Only pending writes (including retries) and own reply POSTs start. No GET. Keep debt
  without expiry. Attach starts one owed read, joined by same-turn load. Retry and verification timers are separate.
- **R12 Privacy.** R6 and W5 only. Confirm by binding, expiry and generation alone. No unconfirmed friend bits
  in requests, decisions or display. OFF changes no peer counter, hint, status, expiry or release schedule.
- **R13 Convergence.** After finite valid taps, eventual reliable service and final resync of each live session,
  no checking or ownPending, C equals its projection. Assert one global result across sessions. Each writer's
  maximal seq fences every smaller one. A foreign OFF either commits after ON or prevents that unseen ON from
  committing. Explicit ON observing it wins. No-ops fence too. Late first OFF service is pending D-137.
- **R14 Lifecycle.** Section 10 rule 6 and section 6 drain. Close on 401, retire on 404 before releasing jobs.
  Bind a single-writer atomic journal to a non-migrating, backup-excluded installation key and monotonic
  reservation marker. Persist newest tuple, era, known and allocation before send. Resume exact retry only
  with intact matching journal. Missing, unreadable, copied or rolled-back state gets a fresh random writer,
  never a restarted sequence under the old one. Reload counters before ON. OFF can bootstrap with base zero.
  No receipts on disk. Clear on logout. Report storage or drain failure. Delivery requires authorization.

**Required failing-first orderings (F-T-028).**

| Finding | Old order and required result |
|---|---|
| 1905 | OFF start, lose ON before service, agreeing GET before or after W2 OFF, late ON at +2 s or detached +5 s. W2 high rejects W1 even with no echo. |
| 1941 | Mutual, lose OFF, confirm newer ON, snapshot G1, late OFF, confirm G1. OFF conflicts so verified mutual cannot mask that late commit. |
| 1942, 1961 | A ON committed, reply lost, B OFF, echo confirmed at A or dropped, A reconnects. Exact retry conflicts even without echo. Also reverse both bits. If A ON never served, B last_off still fences it. |
| 1943 | Lose OFF before service, detach past 30 s, attach at +31 s. Identical OFF is still owed until settled even if the first read says ON. |

**Delta acceptance tests at d5cbce0** (T-028.44/45, pr106-r3-opus-repro and pr106-r3-astra-replay).
- 2041/1981: clone session and reservations. Delay A ON 101 base 0, commit B OFF 1, release A. Require OFF.
  At A high 141, B OFF 101 must succeed without 41 more taps. Repeat with lost journal at high 80 (2042).
- 2043: back up ON v0, write v1, restore, tap OFF with base 1. Require OFF and finite verification.
  Back up OFF, delay ON 1, commit OFF 2, restore, release ON 1. Require OFF even if the backup instead held ON.
- 2044: viewer OFF, compare idle with friend OFF held 1.1 s. Require identical 200 GET at +2 s. Vary snapshot
  +50/+350 ms, confirm at GET ingress +60.2 s. Require identical 410. Repeat at expiry boundaries and on PUT.
- 2045: after each merge parse GET, PUT and event fixtures with every supported reader. Making ownVersion
  required first fails issueOffer. Run typecheck, contracts and DB routes at each step.

### 11.4 Schedule test (stacked PRs after #94; D-130 (5))

**Harness.** Extend ReceiptServer with toggles, warm-up, two writers sharing or splitting login, and W1-W5. At service take snapshots,
execute locked transitions and issue offers. Friend enable emits only on rising mutual, revoke stays silent.
Label controllable promises in send order. Fake schedule and clock, flush microtasks after each choice with a
bounded loop. Choices are serve, deliver, lose before or after service (including late service or permanent
drop), echo, POST timeout, script input and a join of two enabled completions in one turn (both orders).

**Finite DFS (1907, 1922, 1944, 1962).** Replay prefixes from scratch. Phase A freezes timers. S1 branches over
all enabled choices to exhaustion with one fault and one join at most. Two initial reads, one fault, FIFO POSTs
and bounded conflict repeats suffice (only successful competing POSTs can invalidate another snapshot).
Seeds use the script in `consent_schedule_count.py`. Branch over all enabled alternatives within d deviations
for exactly trace length + d choices or until idle. Default to the next trace choice, otherwise oldest enabled
(nonfault first, tie by label). Skip displaced transport steps when impossible, preserve script input order.
Assert every zero-cost trace reaches its last step. Allow scripted faults and joins (1808 needs two losses)
plus at most one extra fault and one extra join. A pre-service loss branches into dropped or late at loss.
Use dropped for h1 and late for h2. Start e ON, f and k1/k4 OFF, k2/k3 as S1 without load.
End of budget always transfers outstanding work to phase B.

**Reliable drain (1945).** Finish remaining script inputs in order, resolve late service, deliver pending replies,
echoes and confirmations FIFO, advance timers when idle, with no further loss. While detached first check R11
and settle pending writes, then attach each detached live session once and verify one read if owed. Drain all
debt, then resync each live session once **serially**, draining before the next. Fail on non-quiescence (50
rounds of draining all ready work then advancing to the next timer, with a 1,000-step runaway guard).
Never resync in a loop. Retired/closed scopes assert silence instead.

**Three layers (1906, 1923).**
1. **Replays**, independent of budgets, preserve saved event orders: 1701, 1801-1808, 1810-1812, both rounds
   of 1821 and 1822 (isolated and UI), T-028.34-35 1901-1903, #106 1901-1905, 1908, both 1909 controls,
   1910, 1921 and all 11.3 traces. Keep 1802's 64 offers here only. For 1921 assert R6 false during OFF,
   omit the contradictory diagnostic equality to unmasked f(C) (1946).
2. **S1 full** starts C on, mutual, revision 1, server mine OFF (missed echo), resync sent and load free.
   Run `python3 -I docs/consent_schedule_count.py` from mobile. S1 sizing model without joins, GET loss after
   service only, gives 426 schedules, max 13. Explorer pins its own counts including joins and pre-service loss.
3. **Seed neighbourhoods** use d=2 for a-d, otherwise 1. Script counts 15 prefixes and 372 possible sets of
   deviation positions (sum of binomial coefficients through d, before enabled-choice filtering or branching).
   Phase A maxima in script order are 15,12,8,7,12,10,18,3,9,10,6,7,5,4,11. Seed a has 13 steps plus at
   least nine completions under the old rule. Its suffix now drains reliably even with W3 outstanding.

| Seed | Start and trace (abridged) | Focus |
|---|---|---|
| a 1821 r3 | on; `flip(false) serve(W1) resync serve(G1) deliver(G1) serve(P1) deliver(W1) flip(true) serve(W2) echo(W2) deliver(W2) deliver(P1) flip(false)` | R7-R9 |
| b 1821 r2 | on; promoted ON echo before the OFF reply's confirmation, no resync, then `flip(false)` | R8, R9 |
| c 1822 r3 | S1; `serve(G1) deliver(G1) load serve(P1) serve(G2) [deliver(P1)+lose(G2)]` | R2-R4, R6 |
| d #106-1902 | on, mutual; `flip(false) serve(W1) flip(true)`, W1 reply and echo late | R6 |
| e 1803 | two sessions: confirmed OFF echo, the other session's ON, the delayed OFF reply, `flip(false)` | R9, R7 |
| f 1903 | two sessions: A `flip(true)` reply late, B `flip(false)` confirmed at A, A `flip(false) flip(true)` | R8 |
| g 1908 | off; ON echo, `resync`, promoted reply, its POST dropped, `flip(false)` echo first, `flip(true)` | R8, R9 |
| h1,h2 1905 | on, OFF lost before service. Separately off, ON, queue OFF, lose W1, confirm W2, serve W1 late | R10 |
| i 1904 | off; `flip(true) flip(false) detach`, W1 reply lost | R11 |
| j foreign | on, friend off; `friend(on)` (event issued), `flip(false) flip(true)` while its POST is held, `friend(off)` | R8, R12 |
| k1-k4 | 1808, 1822 r2 success/loss, T-028.35 1901 in order | R3, R4, R9 |

**Independent oracle.** Record confirmations at the transport before client continuation. At every publish check
R1, R2 and exact R6 including pending mine. When verified require highest delivered revision, no POST or
uncovered doubt (a later successful covering read discharges failure, 1909). Check immediate free-slot OFF,
R8 collapse, R11 and immutable retries per step. Compare each commit with an independent tap/observation log.
Run paired silent-revoke histories with identical clocks, faults and dispatch slots. Compare snapshots, requests,
statuses, timing and opaque receipt shapes until the first authorized differing mutual projection. Include
delayed delivery, lock contention, expiry and conflict. End at R13.

### 11.5 Ordered PRs (D-130, D-136)

Review this proposal before code. Each slice targets ≤400 changed lines including tests, one critical area.
Commit saved failing probes first in the affected slice. Split fixtures or coverage into stacked PRs as needed.

1. Orchestrator adds parallel ordered schemas and versioned fixtures only. Keep legacy exports, strict shapes
   and producers intact. Separate PRs for auth deadlines/session validation, pool isolation, consent migration
   and W3, restore barrier, then v3 routes and delivery behind negotiation. Producers emit required fields before
   any consumer switches. Test coexistence at each merge. Measure W5 latency (GET + confirm ≥4 s) and replay
   delta tests against Postgres. Separate any safety, call or room integration by critical area.
2. **#95** generic resource. Start with 1822, 1901, 1904, 1909, 1910 and R10 failure probes. Replace applyingUntil
   with applying, implement R3-R5 including queued coalesced coverage and backoff independent of verifying flag,
   expose ownPending, prevent detached reads, add consent-only intent/retry hooks. Track seen, ρ and first mark,
   clear ρ per R9 and reset seen only at dispatch. Drop replyOf from offer. Keep settings behaviour.
3. **#94** consent adapter. Start with 1821/1822 UI, 1902/1921, 1903, 1905, 1908, 1941-1943 and 1961.
   Stack transport/deadlines and secure journal separately if needed. Mark doubt before resync, wire R6-R10,
   promote with original mark, settleReply before offer. In consentFixPass (OQ-3, D-130 (2)) replace
   `by: "newer"` with settleReply("newer") then offer (still []), older stays [false], event undefined
   changes [] to [false]. Stop for a D-111 decision before any other expectation change.
4. After #94 and mandatory upgrade, drain old writers and sockets, disable legacy consent routes (400
   invalid_request), backfill under write freeze, activate v3 exclusively before mounting. Test both deployment
   modes in CI. Never mix writers. Keep v2 tests and fixtures against the legacy mode.
5. After #94 stack modelServer, scheduleExplorer and drain tests (1944/1945/1962), replay groups, then S1 and
   seed groups as separate PRs. Demonstrate applicable regressions against 8a20bf1 with a transport adapter.
   Pin actual counts and mutations. Keep prior tests. 1983: script cases 1943, 1944/1962 and 1945 are sizing
   examples only. Commit real failing timer, prefix and attach probes first in their implementation slices.
