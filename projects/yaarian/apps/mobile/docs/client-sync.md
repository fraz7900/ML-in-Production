# Client state sync (T-018 Phase 1 design)

Status: design for review, no implementation. Base: `agent/T-010-yaarian-screens` at 42ce539 (T-010 fix pass D-003).
Sources: tasks/T-018.md, reviews T-010.4 (M2-M4), T-010.5 (1-6), T-010.6 (F-T-010-1), PROJECT.md "Accepted
limitation: M1 delivery model". Acceptance tests: `__tests__/clientSync.acceptance.test.ts` (section 8).

## 1. Problem

Today each screen owns its sync object (`ConsentToggle` creates `ConsentSync`, `SettingsScreen` applies whatever
its own promise returns). Three defect families follow, all found by review:

- **Lifetime.** Leaving a screen disposes its queue, so the user's latest intent is dropped (T-010.5 #1).
- **Ordering and certainty.** A lost reply is treated as "the cached state is true", so a newer intent that matches
  that unverified cache is discarded (#2); a slow, older completion overwrites a newer confirmation (#4).
- **Freshness.** Nothing re-reads the server after a WebSocket reconnect or app foreground (#3), although events
  are best-effort hints in M1.

## 2. One owner: the session scope

A `SessionScope` is created when a session becomes signed in and closed when it ends. It is owned next to
`AuthController` in `AppRoot`, NOT inside the React tree of `SignedInApp` (that tree unmounts as soon as the state
leaves `signedIn`). It holds, for that session only:

- the session-pinned `ApiClient` (`rootApi.forSession(token)`), the `EventBus` and the event socket;
- one `Resource` per synced object (section 3), created lazily and kept until the scope closes;
- the `generation` number and the refresh scheduler (section 6).

Screens read a resource with `useSyncExternalStore(resource.subscribe, resource.getSnapshot)` and send intents with
`resource.intend(value)`. Unmounting only unsubscribes the view. Nothing a screen does can cancel a mutation.

## 3. Resource state

Every resource has the same state, held immutably (each change produces a new snapshot):

| Field | Meaning |
|---|---|
| `confirmed` | the last value the server stated (reply, read or live event); `null` before the first read |
| `confirmedStamp` | the stamp (below) of the request or event that produced `confirmed` |
| `desired` | the newest user intent not yet confirmed, or `null` |
| `inFlight` | the one mutation currently sent: `{ stamp, key, payload, generation }`, or `null` |
| `uncertain` | a reply was lost or ambiguous; `confirmed` may be wrong until a read succeeds |
| `notice` | the last refusal or failure as friendly text |

**Stamp (the client-side revision).** The contracts carry no server revision (see section 9), so the scope keeps
one monotonic counter. Every request takes a stamp when it STARTS; a live event takes a stamp when it ARRIVES.

Ordering rules (these close T-010.4 M4 and T-010.5 #4):

1. At most one mutation in flight per resource. New intents only replace `desired`; the newest intent is sent
   when the current one settles (intents coalesce, they are never queued as history).
2. A reply or read is applied only if its stamp is greater than `confirmedStamp`. An older completion never
   replaces a newer confirmation.
3. A read is also ignored while a mutation is in flight, or if a mutation with a greater stamp has settled since
   the read started (the read may predate that write).
4. A live event is newer than anything in flight. If the in-flight reply later disagrees with it, the resource
   becomes `uncertain` (section 5); there is no revision to decide which is newer.
5. The view shows `desired ?? confirmed`, plus a pending marker while `desired !== null` and a "checking"
   marker while `uncertain`.

Resources in M1:

| Resource | Key | Read | Write | Write meaning |
|---|---|---|---|---|
| consent | friendshipId | `GET /v1/friendships/:id/call-consent` | `PUT` same path `{friendshipId, enabled}` | absolute set |
| call settings | singleton | `GET /v1/me/call-settings` | `PUT` full object (fresh GET + field patch, `CallSettingsWriter`) | absolute set, last-writer-wins across devices until T-014 |
| quiet window memory | accountId | secure store | secure store, only while the session is live | local |
| friendships | list | `GET /v1/friendships` | (`POST /v1/blocks`) | not idempotent |
| requests | list | `GET /v1/friend-requests` | `POST /v1/friend-requests`, `POST .../:id/actions` | not idempotent |
| messages | friendshipId | `GET /v1/friendships/:id/messages` | `POST` same path | not idempotent |

For call settings, each intent is a FIELD patch (`receiveCalls` or `quietHours`). The screen shows the resource,
never the value its own promise returned. Remembering the local quiet window is a side effect of a confirmed
quiet-hours write; it never writes back into the resource (fixes #4: the slow "remember" step finished last and its
stale snapshot was applied).

## 4. Mutations and idempotency keys

Each mutation gets a key from `expo-crypto` `randomUUID()` (already a dependency) when the intent is first sent.
The key stays the same for every retry of THAT intent; a newer intent gets a new key. The contracts have no
idempotency header today, so in Phase 2 the key is kept in memory only (ordering, logs-free diagnostics, tests),
and is sent as a header only after the contract change in section 9 lands.

Retry policy until then:

- **Absolute-set PUTs** (consent, call settings) are safe to resend: sending "enabled = false" twice ends in the
  same state. The scope may resend the newest intent after an ambiguous failure.
- **POSTs** (chat send, friend request and its actions, block, report) are never replayed automatically. After an
  ambiguous failure the item is marked "may not have been sent", the chat draft is kept, and the next read
  resolves it (a new message `from` me with the same text, absent from the list read before the send, means it
  was sent; no client/server clock comparison). The user decides whether to send again.

## 5. Uncertain state

- **Enters** on a write that ends in a network error, a timeout, a 5xx, a malformed reply (`invalid_response`), or
  a reply that crosses a disagreeing live event.
- **While uncertain**, `confirmed` is never used to decide that `desired` is already satisfied. This is the exact
  bug in T-010.5 #2 (`consentSync.ts` pump: `desired === server.mine` against a stale cache).
- **Resolves only** by a successful read stamped after the ambiguous write started, or by a successful reply to a
  NEWER absolute-set write (that write defines the state).
- **Verification read fails:** if there is a `desired` intent and the resource is absolute-set, send it (it is
  safe to resend and its reply resolves the uncertainty). Otherwise stay uncertain and retry the read with backoff
  (1 s doubling to 30 s) and on every refresh trigger.
- **Refusals** (4xx with a known code such as `not_warmed_up`) are certain: drop `desired`, keep `confirmed`,
  show the notice. No re-read.

## 6. Refresh on reconnect and foreground

Per the M1 delivery model, events are hints and the client resyncs over REST:

- **Triggers:** every socket `open` (including the first: it closes the gap between the initial reads and the
  socket), and `AppState` `change` to `active`.
- **What:** friendships; requests (both directions, even when the Requests tab is not mounted); messages of the
  open chat (merged by id; the draft is untouched); consent for every friendship that has a view, a desired intent
  or is uncertain; call settings, followed by one quiet-hours resync (`QuietHoursSync.resync`).
- **Coalescing:** one refresh runs at a time; triggers during a run queue exactly one follow-up (the
  `QuietHoursSync` pattern). Refresh reads obey rules 2 and 3, so they never undo an in-flight write.

## 7. Session generation and the sign-out drain

- `generation` increases when a scope opens and when it closes. Every async completion (reply, read, storage
  result, timer) is applied through `scope.guard(generation, apply)`: dropped if the scope is closed or the number
  is stale. This generalises the token check that `SessionStore.save` and `saveQuietWindow` already do.
- **User sign-out** (`AuthController.signOut`, `signingOut` state from F-T-010-1):
  1. The token stops counting at once (`token()` is null; the scope accepts no new intents, stops refresh and
     closes the socket).
  2. Storage cleanup starts at once and is NOT delayed by the drain: `SessionStore.clear` writes the durable
     cleanup intent first, so a restart at any point never restores the account (F-T-010-1, signOutPersistence
     tests).
  3. In parallel, the drain sends the newest `desired` of each absolute-set resource over the session-pinned
     client, so a "turn calls off" tapped just before sign-out still reaches the server (TB2: revoking is
     immediate). POSTs are not sent. The drain is bounded by `SIGN_OUT_DRAIN_MS` (5 s); anything still running
     after that is abandoned (its result is dropped by the generation guard).
  4. Registration is shown only after BOTH cleanup and drain settle; a cleanup failure keeps the existing
     warning with retry.
- **A 401** (`sessionRejected`) closes the scope with no drain: the token is dead, queued intents are dropped.
- **Start over with unreadable storage** keeps T-010's behaviour (`clear(null)` deletes the key without reading).
- **Save status** stays owned by `AuthController` (T-010 finding 6): signed in without a persisted token is allowed
  only while the storage notice is shown on every signed-in screen, including profile setup and chat. The scope
  reads that status; it never writes the session key itself.
- Known limit: an app kill during the drain loses the unsent intent (memory only). The server keeps the previous
  value; the next session's first read shows it.

## 8. Acceptance tests

`__tests__/clientSync.acceptance.test.ts`. `it.failing` = reproduced against current code (verified to fail at the
final assertion, not in setup); Phase 2 flips each to `it` in the slice named. `it.todo` = specified here, written
as a real test in that slice.

| ID | Given / when / then | Source | Now | Slice |
|---|---|---|---|---|
| A1 | consent OFF, enable in flight, user flips OFF and leaves chat / enable reply arrives / a PUT `enabled:false` is sent | T-010.5 #1 | failing | 1 |
| A2 | consent OFF, enable in flight, user flips OFF / enable fails ambiguously, verification GET fails / disable is still sent; view and server end OFF | T-010.5 #2 | failing | 1 |
| A3a | signed in / socket opens, closes, reopens / friendships re-read on each open | T-010.5 #3 | failing | 3 |
| A3b | signed in / app returns to foreground / friendships re-read | T-010.5 #3 | failing | 3 |
| A3c-f | as A3a/b / requests, open-chat messages, consent, call settings + quiet resync re-read | T-010.5 #3 | todo | 3 |
| A3g | refresh running / more triggers / exactly one follow-up | T-010.4 M2 pattern | todo | 3 |
| A3h | write in flight / refresh read returns older state / confirmation kept | rule 3 | todo | 3 |
| A4 | quiet save done on server, "remember" slow; receive-calls turned ON and confirmed / remember finishes / Settings still shows ON | T-010.5 #4 | failing | 4 |
| A5a | storage reads always fail / start over / session key deleted | T-010.5 #5 | green: `sessionLifecycle.test.ts` | kept |
| A5b | registration save fails / profile setup, loading or chat shown / storage notice visible | T-010.5 #6, T-010.6 minor 1 | green: `sessionLifecycle.test.ts` | kept |
| A5c | registration save in flight / sign-out, restart during cleanup, cleanup fails / no token on disk, no account restored, warning with retry | T-010.5 #6, T-010.6 F-T-010-1 | green: `signOutPersistence.test.ts` | kept |
| A6a | intent in flight / sign-out, then reply / not applied, no further request | section 7 | todo | 2 |
| A6b | consent disable pending / sign-out / disable sent; session key still erased | section 7, TB2 | todo | 2 |
| A6c | request hangs / sign-out / abandoned after `SIGN_OUT_DRAIN_MS`, cleanup done, registration shown | section 7 | todo | 2 |
| A6d | intents pending / 401 / nothing more sent | section 7 | todo | 2 |
| A6e | quiet save confirmed after sign-out / nothing written to secure storage | T-010.4 M3 | todo | 4 |
| A7a | chat send fails ambiguously / draft kept, item "may not have been sent", resolved by next read | section 4 | todo | 5 |

Existing tests that already cover sync scenarios and must stay green, unchanged in meaning (they may be re-pointed
at the new objects, never weakened): T-010.4 M2 `quietHoursSync.test.ts` and `behaviour.test.ts` "foreground resync";
M3 `sessionStore.test.ts` and `behaviour.test.ts` "storage across session generations"; M4 `consentSync.test.ts`
and `behaviour.test.ts` "consent switch"; T-010.5 #5 and #6 `sessionLifecycle.test.ts`; T-010.6 F-T-010-1
`signOutPersistence.test.ts`; T-010.5 minor (a send clears a newer draft) `chatDraft.test.ts`.

## 9. Contract needs (for the orchestrator; nothing here is assumed to exist)

1. **Idempotency key** on every non-idempotent POST (messages, friend requests and actions, blocks, reports):
   header `Idempotency-Key: <uuid>`, deduplicated per account for at least 24 h, replay returns the first result.
   Lets section 4 retry POSTs safely.
2. **Resource revision** on `CallConsentState` and `CallSettings` replies and on `consent.updated` events: a
   per-resource monotonic integer. Replaces the client stamp for ordering replies against events and removes the
   extra read in rule 4.
3. **Conditional or field-level CallSettings writes** (`If-Match: <revision>` or PATCH): already T-014.
4. **A settings event** (`call_settings.updated`) so another device's change reaches an open Settings screen.

## 10. Phase 2 slices (each about 400 changed lines or less, excluding tests; in order)

1. `sync/resource.ts`: the pure resource state machine (sections 3 and 5) and the stamp counter; port `ConsentSync`
   onto it. Flips A1, A2; keeps the M4 tests.
2. `sync/sessionScope.ts`: scope ownership in `AppRoot`, generation guard, sign-out drain wired into
   `AuthController` alongside `clear`. Adds A6a-d. Needs T-010 (PR #9) merged first.
3. Refresh scheduler: socket `open` and `AppState` triggers, coalescing, friendships, requests, open-chat
   messages, consent. Flips A3a, A3b; adds A3c-h.
4. Call settings as a resource (field-patch intents over `CallSettingsWriter`), quiet-window memory as a side
   effect; re-enable the consent toggle and Settings UI and update `parkedModules.test.ts`. Flips A4; adds A6e.
5. Chat send status ("may not have been sent", no replay). Adds A7a. Retries of POSTs wait for contract need 1.

Not in T-018: cross-device CallSettings conflicts (T-014, accepted M1 limitation); durable outbox and cursor
replay (T-017); calls (T-015 builds on this scope).
