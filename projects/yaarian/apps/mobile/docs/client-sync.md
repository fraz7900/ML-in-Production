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

## 11. Ordering rule for receipt-confirmed consent (D-126, D-130)

Status: design rule for the one implementation pass on #95 and #94 (D-124, D-126), revised once for the round-1
reviews (D-130). Where it differs from section 10, this section wins. No `packages/shared` change is needed.

### 11.1 Why three rounds regressed in the same place

Two server facts (revision-design addendum, "Backend slice 2 rework"):
- **S1.** A successful confirmation answers only that offer's revision. Equal revisions carry the same projection; a
  higher revision was confirmed later.
- **S2.** Only a successful confirmation rotates the generation; GET, PUT and events do not. An offer issued BEFORE my PUT
  can be confirmed AFTER it, at a higher revision: revision order is confirmation order, not my write order.

The code mixed three orders: completion (which callback ran last), revision, and my own writes. 1822: a hold released
by whichever read completed. 1821: a higher revision (an OFF read issued before my ON PUT) taken as newer than my ON
reply. The rule gives each order one job: **revision decides `C`; send order (`seq`) decides what a read verifies or
supersedes; my write order decides the reply record and what "mine" shows; completion order decides nothing.**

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
| `armed` | after an ambiguous PUT failure: the newest intent must be re-checked by the next verified read (R10) |

### 11.3 Invariants

- **R1 Revision only.** `C` changes only through a successful confirmation, only to a strictly higher revision. A GET
  answer, a PUT reply or an event never writes `C`; completion order never decides it.
- **R2 No unapplied verified state (1822).** When a read job's confirmation settles, every read then in `flying` joins
  `applying`; each read leaves it only when that read completes. Event and reply confirmations apply in the step that
  settles them.
- **R3 Who clears doubt (1901).** Exactly one thing clears `D` (and resets backoff and the superseded run): a read with
  `seq > D` whose own confirmation succeeded. Not a write reply, an event or reply confirmation, an earlier read, attach
  or a timer.
- **R4 Read failures (1901, 1924).** A GET lost with no offer is never a doubt source and changes nothing else: if it
  covered `D` (`seq > D`) it starts the backoff (1 s doubling to 30 s), whatever its `verifying` flag, and `D` stays;
  otherwise (a `load` with no doubt) it sets only the load notice. In the 1822 schedules the lost G2 therefore leaves G1
  to verify: published `[2]`, `checking` false. A read whose offer arrived but whose confirmation failed marks doubt
  at its own start; a 409 or 410 repeats it at once up to `SUPERSEDED_LIMIT` (3), then backs off.
- **R5 Doubt sources (complete list).** `D := max(D, mark)` on: a `resync` trigger (mark at the trigger, before its
  read: events may have been missed; a coalesced queued resync read counts as covering, so no extra GET); an ambiguous
  PUT failure (mark now); a failed, expired, timed-out or lost confirmation of an event or reply (mark = the receipt's
  first arrival, also for a promoted echo); a read's failed confirmation (R4); an event or read abandoned while
  detached (mark now).
- **R6 What is shown (1902, 1921).** `checking = D ≠ none ∨ unresolved > 0 ∨ applying ≠ ∅`. `ownPending = desired ≠ ∅
  ∨ a PUT in flight ∨ ρ ≠ none ∨ armed`. "Mine" shows the newest own value (`desired`, else the PUT in flight, else
  `ρ` or the armed intent) while `ownPending`, else `C.mine`. The mutual note and the call action show only when
  `¬checking ∧ ¬ownPending` and `C` is mine, mutual and warmed up; otherwise both are hidden. So a confirmed "both on"
  never shows while any own turn-off or turn-on is unresolved, including a queued reversal behind an in-flight PUT.
- **R7 Turn-offs.** One PUT in flight. A turn-off is dispatched as soon as the slot is free; it never waits for a read,
  a confirmation, a foreign offer or a timer, and it is never retired by value, only by the settle of its own `gen`.
- **R8 Enables (1903, 1908).** An enable waits only while `foreign > 0`. It is retired at idle dispatch only when `D`
  is none, `foreign = 0`, `ρ` exists with value on, and every receipt in `seen` is `ρ`'s own (nothing else arrived
  since that PUT was dispatched: the uncontested M4 collapse). Otherwise it is sent. The one accepted loss is D-130 (3):
  an enable may be lost when another session of the same user turned consent off and its echo has not arrived; it fails
  closed, and it is a consent limit of its own, not the CallSettings last-writer-wins clause.
- **R9 Reply record.** `ρ` is set by a PUT reply whose receipt is not already settled (incl. a promoted echo), with `at`
  per 11.2. It is cleared ONLY by (a) its own confirmation's success, (b) a read with `seq > ρ.at` whose confirmation
  succeeded, or (c) the dispatch of my next PUT, even if that PUT's reply installs no record (1908). Never by `C`
  rising through another confirmation (S2), doubt or a failed write.
- **R10 Ambiguous PUTs and late commits (1905).** An ambiguous PUT (network error before or after service, timeout,
  5xx, malformed reply) may commit now, never, or later than a newer PUT: client serialization does not fix server
  order. Its `gen` retires as in section 4, the resource enters `armed` and doubt (R5). While `armed`, every verified
  read (R3) that disagrees with the newest own intent re-sends that intent once (absolute set; the user's newest choice
  wins over a possibly late own commit), and one more verified read follows it. `armed` ends at the first verified read
  that agrees, or after `LATE_COMMIT_MS` (30 s) from the last ambiguous failure with no disagreement since. The user sees
  the newest own value with "checking" meanwhile (R6). Limit: a commit later than `LATE_COMMIT_MS` (OQ-6) shows as the
  server's value on the next read; it is never hidden.
- **R11 Detached (1904).** A detached resource starts only the PUTs of pending entries and the POSTs of my own replies:
  no GET, even with a pending write or doubt. Doubt raised while detached is owed; attach starts exactly one read.
- **R12 Privacy.** Friend-derived output follows R6 only. An unconfirmed offer's `mutual` never reaches a snapshot, a
  decision or a request; whether `checking` shows depends only on what is pending, never on an offer's content; a
  verified snapshot never shows a revision below the highest received; a friend's silent change alters no snapshot
  or request before an offer served after it arrives.
- **R13 Convergence.** After the reliable drain and a final resync: `¬checking`, `¬ownPending`, `C` equals the server's
  projection, and the server's `mine` equals the newest own intent, except the D-130 (3) case (S6 then asserts only
  that no turn-off is lost).
- **R14 Lifecycle** as section 10 rule 6 (finishing, closed, 404, 401), with R11 for detached.

### 11.4 Schedule test (stacked PRs after #94; D-130 (5))

**Harness.** `test-support/modelServer.ts`: the `ReceiptServer` rules plus the real toggles (`mine`, friend on, warmed
up). A GET or PUT takes its snapshot and generation when SERVED; a PUT commits `mine` and issues one receipt for its
reply and its echo; a friend enable that makes consent mutual issues a friend event offer, a revoke issues nothing.
`test-support/scheduleExplorer.ts`: every API call returns a controllable promise labelled in send order (`G1`,
`W1(false)`, `P2<-G1`); `schedule` and `now` are fake; after each choice it drains microtasks only (bounded
`await Promise.resolve()` loop).

**Choices.** `serve(x)`; `deliver(x)`; `lose(x)` (before or after serve; a PUT or POST lost before serve may still be
served later: a late commit); `echo(Wn)`; `timeout(Pn)`; script actions (`flip(v)`, `resync`, `load`, `detach`,
`attach`, `friend(on|off)`); a **join** (two completions in one turn).

**Finite by construction (1907, 1922).** Phase A takes choices with budgets per schedule: at most 1 fault (`lose` or
`timeout`), 1 join and 16 choices; timers are frozen (a `fire` is never a choice). New requests in phase A come only
from script actions, at most `SUPERSEDED_LIMIT` conflict repeats and one fault recovery, so phase A ends. Phase B, the
reliable drain, starts when no choice is enabled: fire timers, serve and deliver everything in default order with no
fault, `resync`, repeat until nothing is pending (at most 50 rounds, else the schedule fails as non-quiescing). A
schedule that reaches the 16-choice limit fails.

**Three layers (1906, 1923).**
1. **Replays**, independent of any bound, verbatim: 1701, 1801-1808, 1810-1812; 1821 (rounds 2 and 3); 1822 (rounds 2
   and 3, isolated and UI); the round-3 Opus probes (T-028.34-35 IDs 1901-1903); the #106 round-1 reproductions
   1901-1905, 1908, 1909 (both controls), 1910 and 1921. 1802's 64-offer burst is a replay only.
2. **S1, full**: `C` = on, mutual, rev 1; the server holds mine off (another session, echo lost); `resync` at start,
   `load` free. The counting model `docs/consent_schedule_count.py` gives 426 schedules, the longest 13 choices,
   without joins (with one `fire` allowed it gives 70,989, hence frozen timers). The round-1 figures 508 and 79,081
   came from an earlier model with no budgets and no conflicts (79,081 = the event before, between or after the two
   GETs); both are withdrawn. The explorer pins its own measured count, joins included.
3. **Seed neighbourhoods**: the default choice is the seed's next event when enabled, else the oldest enabled one; any
   other choice costs 1. d = 2 for seeds a-d, d = 1 for the rest. Each seed is reached at cost 0, so its neighbours are
   explored whatever their sort order.

| Seed | Start and trace (abridged) | Focus |
|---|---|---|
| a 1821 r3 | on; `flip(false) serve(W1) resync serve(G1) deliver(G1) serve(P1) deliver(W1) flip(true) serve(W2) echo(W2) deliver(W2) deliver(P1) flip(false)` | R7-R9 |
| b 1821 r2 | on; promoted ON echo before the OFF reply's confirmation, no resync, then `flip(false)` | R8, R9 |
| c 1822 r3 | S1; `serve(G1) deliver(G1) load serve(P1) serve(G2) [deliver(P1)+lose(G2)]` | R2-R4, R6 |
| d #106-1902 | on, mutual; `flip(false) serve(W1) flip(true)`, W1 reply and echo late | R6 |
| e 1803 | two sessions: confirmed OFF echo, the other session's ON, the delayed OFF reply, `flip(false)` | R9, R7 |
| f 1903 | two sessions: A `flip(true)` reply late, B `flip(false)` confirmed at A, A `flip(false) flip(true)` | R8 |
| g 1908 | off; ON echo, `resync`, promoted reply, its POST dropped, `flip(false)` echo first, `flip(true)` | R8, R9 |
| h 1905 | on; `flip(false)` lost before serve; and on: `flip(true)` timed out, `flip(false)` confirmed, late commit of W1 | R10 |
| i 1904 | off; `flip(true) flip(false) detach`, W1 reply lost | R11 |
| j foreign | on, friend off; `friend(on)` (event issued), `flip(false) flip(true)` while its POST is held, `friend(off)` | R8, R12 |
| k 1808, 1822 r2, T-028.35 1901 | their recorded traces | R3, R4, R9 |

**Checks.** At every publish: revisions never decrease (R1); "mine", the note and the call action follow R6 exactly
(friend output off whenever `checking` or `ownPending`; equal to `f(C)` otherwise); while not checking, `C` is the
highest revision delivered (recorded by the fake API's own `.then`, which runs before the client's continuation), no
POST is in flight, and no doubt source (R5) occurred after the last verifying read. An offer that failed and was
covered by a later verifying read is not outstanding (1909). After each choice: when the newest intent is OFF, the
slot is free and that OFF is unsent, `PUT false` was sent in that step (an OFF queued behind a PUT in flight is not
required, so M4's one-PUT collapse stays legal, 1909); no GET while detached, no POST while detached except my own
reply's, one GET on attach when owed (R11). Privacy differential: each schedule with `friend(off)` reruns without
it; snapshots and requests match up to the first delivery of an offer served after it (R12). At the end: R13. Tests
first: seeds a, c, d, f, g, h, i and their replays fail at 8a20bf1.

### 11.5 What changes in the code (one pass; D-130 (5))

**#95** (`revisionResource.ts`, generic):
1. `applyingUntil` becomes the set `applying` (R2).
2. R3-R5: a lost GET is not a doubt source; a failed read with `seq > D` backs off whatever `verifying` is (today only
   verifying reads back off, so a lost `resync` read would loop); `covered()` also counts a queued coalesced refresh.
3. R11: `drain` starts no read while detached, even with pending entries.
4. R9: `noteReply(values, receipt, at)`; `settleReply(receipt)`; `applyFresh` clears `ρ` only when `seq > ρ.at`;
   `dispatchWrite` clears `ρ` and `seen`; `offer(state)` loses `replyOf` and, like `markDoubt`, `settleFailure` and
   `applyReply`, stops clearing `ρ`.
5. R7, R8: `RevisionSpec.retiresByValue?(field, value)` (consent: enables only) and `noteOffer(receipt)` for `seen`.
6. R10: `armed` with `LATE_COMMIT_MS`, set by `settleFailure` on an ambiguous failure; `applyFresh` re-sends the newest
   intent once on disagreement.

**#94** (`consentSyncV2.ts`):
7. R5: `resync` marks doubt before `refreshCoalesced`.
8. R6: `build` hides the note and the call action while `checking` or `ownPending` (the resource exposes `ownPending`).
9. The confirmation callback calls `settleReply` for a reply job, then `offer(confirmed)`; every arriving offer calls
   `noteOffer`; a promoted echo keeps its arrival mark.
10. Tests (D-130 (2), OQ-3): in `consentFixPass.test.ts` "the stating reply's own confirmation, and an event's, do clear
    it", the helper changes arity: `by: "newer"` becomes `settleReply("newer")` then `offer(state)` (still `[]`),
    `by: "older"` stays `[false]`, and the event case `by: undefined` changes from `[]` to `[false]` (S2: an event's
    offer may predate my PUT). No other existing expectation changes; if one must (D-111 condition 1, e.g. through R5's
    resync doubt or R10's re-send), the pass stops and asks.

**Stacked after #94** (about 400 changed lines each): PR A `modelServer.ts` and `scheduleExplorer.ts`; PR B
`consentSchedules.test.ts` (replays, S1, seeds) and the section 10 rule 5 pointer to R7-R9.

### 11.6 Open questions

- OQ-3 accepted as a correction (D-130 (2)); OQ-4 accepted only as the narrow limit in R8 (D-130 (3)); OQ-5 not for M1
  (D-130 (4)).
- **OQ-6** (backend): confirm that a PUT whose client gave up cannot commit later than `LATE_COMMIT_MS` (30 s) after
  the client's failure (request handling and lock-wait budgets, T-025). If it can, R10's window grows to that bound.
