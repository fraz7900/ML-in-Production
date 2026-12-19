# Client state sync (T-018 Phase 1 design)

Status: design for review, no implementation. Base: `agent/T-010-yaarian-screens` at 42ce539; the D-011 pass (3e5d4bf)
is taken into account. Sources: tasks/T-018.md, reviews T-010.4 (M2-M4), T-010.5 (1-6), T-010.6, T-018.1 (fix pass 1),
PROJECT.md "Accepted limitation: M1 delivery model". Acceptance tests: `__tests__/clientSync.acceptance.test.ts`.

## 1. One owner: the session scope

A `SessionScope` opens when a session becomes signed in and closes when it ends. It lives next to `AuthController` in
`AppRoot`, NOT in the `SignedInApp` tree (that unmounts when the state leaves `signedIn`). Per session it holds the
session-pinned `ApiClient` (`rootApi.forSession(token)`), the `EventBus` and socket, one `Resource` per synced object
(created lazily, kept until the scope closes), the `generation` and the refresh scheduler. Screens read with
`useSyncExternalStore(resource.subscribe, resource.getSnapshot)` and call `resource.intend(field, value)`. Unmounting
only unsubscribes; nothing a screen does cancels a mutation.

## 2. Resource state and ordering

Each change produces a new immutable snapshot:

| Field | Meaning |
|---|---|
| `confirmed` | the last value the server stated in a reply or an accepted read; `null` before the first read |
| `desired` | pending intents PER FIELD: `field -> { value, gen }`; a key that is present holds its value even when it is `null` (quiet hours off) |
| `inFlight` | the one mutation sent: `{ fields: field -> gen, key, generation }`, or `null` |
| `epoch` | increases when a mutation starts and when it settles (the client-side revision) |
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
3. **A read never crosses a write.** A read records `epoch` and whether a mutation was in flight when it STARTS. It is
   accepted only if nothing was in flight at its start and `epoch` is unchanged at its end. Otherwise it is discarded
   and one fresh read is queued for after the write settles. (F-T-018-2 / A3h: GET starts during the PUT, the PUT
   confirms ON, the GET returns OFF: ON is kept.)
4. **Events are hints.** Without a server revision (section 8), a live event is never written into `confirmed`. An
   event that differs from `confirmed`, or arrives while a mutation is in flight, queues a coalesced read that obeys
   rule 3. (F-T-018-3 / A8: a delayed `consent.updated` ON after a confirmed disable triggers a read, not ON.) Once
   contract need 2 lands, an event with a revision greater than the confirmed revision may be applied directly.
5. **View** per field: the desired entry if present, else `confirmed`; a pending marker while any entry exists and a
   "checking" marker while `uncertain`. When not uncertain, an entry equal to `confirmed` is retired without a request.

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
  read with backoff (1 s doubling to 30 s) and on every refresh trigger.

## 5. Refresh on reconnect and foreground

- **Triggers:** every socket `open` (including the first) and every `AppState` `change` to `active`.
- **What:** friendships; requests (both directions, even when the Requests tab is not mounted); messages of the open
  chat (merged by id; the draft is untouched); consent for every friendship with a view, a pending entry or
  `uncertain`; call settings, followed by one quiet-hours resync (`QuietHoursSync.resync`).
- **Coalescing:** one refresh at a time; triggers during a run queue exactly one follow-up. Refresh reads obey rule 3.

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
     not sent. A 401 during the drain ends it at once and drops what is left.
  4. The scope closes when the drain finishes or after `SIGN_OUT_DRAIN_MS` (5 s); later completions are dropped by the
     guard and start nothing. Registration is shown only after cleanup AND drain settle; a cleanup failure keeps the
     warning with retry.
- **A 401** outside sign-out closes the scope with no drain: the token is dead, pending entries are dropped.
- **Restart guarantee (narrowed, F-T-018-6):** a restart never restores the account ONCE the cleanup intent is durable.
  The intent is best effort and queues behind earlier saves; a restart before it lands may restore the account (a
  known window, tested only from the durable point). Replays keep the D-011 `ownerToken` check.
- **Start over with unreadable storage:** `clear(null)` attempts a best-effort identity read and deletes the key even
  if that read fails (T-010.5 #5).
- **Save status (F-T-018-8):** `AuthController` tracks the registration save as pending, saved or failed per generation.
  Signed in without a persisted token is allowed only while the storage notice shows (pending or failed) on every
  signed-in screen, including profile setup and chat. The scope only reads this status.
- **D-024 (pending):** if the human defers F-T-010-6 (a rejected account revived by a replaced cleanup record) and
  F-T-010-7 (a legacy quiet-only record erasing the shared session), slice 2 owns them as release blockers, with the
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
   per-resource monotonic integer. Lets events apply directly (rule 4) and orders replies against reads.
3. **Conditional or field-level CallSettings writes** (`If-Match: <revision>` or PATCH): already T-014.
4. **A settings event** (`call_settings.updated`) so another device's change reaches an open Settings screen.

## 9. Phase 2 slices (each about 400 changed lines or less, excluding tests; in order)

1. `sync/resource.ts`: the per-field resource state machine (sections 2 and 4); port `ConsentSync` onto it. Flips
   A1, A2, A8; adds A2b, A4c; keeps A3h and M4.
2. `sync/sessionScope.ts`: scope ownership in `AppRoot`, generation guard, draining state, sign-out drain beside
   `clear`, registration save status. Adds A5d, A6a-d (and A5e-f if D-024 defers). Needs PR #9 merged first.
3. Refresh scheduler: socket `open` and `AppState` triggers, coalescing, friendships, requests, open-chat messages,
   consent, and the call-settings trigger. Flips A3a, A3b; adds A3c-e, A3f (trigger), A3g.
4. Call settings as a resource; quiet-window memory as a side effect; re-enable the consent toggle and Settings UI
   and update the parked list. Flips A4; adds A3f (resource), A4b, A6e.
5. Chat send status ("may not have been sent", no replay). Adds A7a. POST retries wait for contract need 1.

Not in T-018: cross-device CallSettings conflicts (T-014); durable outbox and cursor replay (T-017); calls (T-015).
