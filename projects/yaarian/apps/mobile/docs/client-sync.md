# Client state sync (T-018 Phase 1 design)

Status: design for review, no implementation. Base: `agent/T-010-yaarian-screens` at 42ce539; the D-011 pass (3e5d4bf)
is taken into account. Sources: tasks/T-018.md, reviews T-010.4 (M2-M4), T-010.5 (1-6), T-010.6, T-018.1 (fix pass 1),
T-018.2 (fix pass 2, D-034), PROJECT.md "Accepted limitation: M1 delivery model". Acceptance tests: `__tests__/clientSync.acceptance.test.ts`.

## 1. One owner: the session scope

A `SessionScope` opens when a session becomes signed in and closes when it ends. It lives next to `AuthController` in
the app's owner (`session/appOwner.ts`, one for the running app, D-342), NOT in a screen: `AppRoot` and the
`SignedInApp` tree only show it, and unmounting them closes nothing in it. Per session it holds the
session-pinned `ApiClient` (`rootApi.forSession(token)`), the `EventBus`, one `Resource` per synced object
(created lazily, kept until the scope closes), the `generation` and the refresh scheduler. The event socket is NOT the
scope's: it belongs to the screen (`SignedInApp`), which opens it, publishes what arrives into the scope's `EventBus`,
and closes it when it goes away. Without a screen there is no socket and no event arrives. Screens read with
`useSyncExternalStore(resource.subscribe, resource.getSnapshot)` and call `resource.intend(field, value)`. Unmounting
only unsubscribes; nothing a screen does cancels a mutation. Screens get a synced object only through
`scope.owned(key, create)`: one object per key until the scope closes, and none from a draining or closed scope. The
owned object, not the screen, subscribes to the scope's `EventBus`. Detaching a view stops notifications only: pending
entries, in-flight requests and owed reads still complete, and failed reads keep their backoff. A detached resource with
no pending entry and nothing in flight starts no new request until it is attached again or its scope closes.

The scope also owns the box for a block or a report that failed (`viewmodel/safetyOutbox.ts`, F-T-033-541, D-351). The
one rule (F-T-033-621, 641): a failure that a screen says is held until the same request has arrived or the person
closes it (the box, or the ended call); and when a newer report about the same person from the same place was sent, an
older one that was clearly refused goes, while one of unknown fate stays and is said to be an earlier version
(F-T-053-43). Going back is not reading (D-360): a screen that goes away, by Back, another tab
or being built again, hands it to the box; so does a screen that is already gone when the request fails, and a panel
whose line a different report takes (F-T-033-821, 841). One report of the session is on its way at a time (D-466): until
it is answered, or for 30 s, every "Send report" reads "Sending…" and a report in the box cannot be tried again; a Block
is never held up. "Try again" and "Close" act on what the box shows, the newest report first; a report that fails again
goes behind the person's others, and one closed in the box is not handed back by a panel (F-T-033-864, 865). A failed block on a call
is held by the scope: the ended call says it, also after the screen is built again, and the box takes over if another
call replaces it first (F-T-033-582). One `SafetyNotices` shows the box on whatever screen is there, until the person
taps "Try again" or "Close", or the server accepts the same request (its answer, or `block.applied`).

What a failed Block says (D-363, D-449, D-473): every Block of the signed-in app goes through the call controller, which
only answers worked or failed, so after any failure, a refusal (400, 404, 429) included, the app says that it does not
know. A refusal keeps its own words only where a panel sends the request itself. When `block.applied`, a late answer or
a repeat (204) shows that the block is stored, a chat or profile panel that said the doubt says "Blocked.". The box drops
its entry. An ended call drops the doubt and the Block without a word, written or spoken. The call runtime, not the
component, keeps the other person's handle for the length of the call screen (`CallRuntime.peerName`, F-T-041-1041).

Only the place in front speaks to a screen reader (F-T-033-721): while the call's screen is up, the open chat or the
content of the tabs under it (`ui/Underneath.tsx`) is silent and hidden, and what it wrote meanwhile is not announced
later. The row of tabs, the storage warning and the update notice are not wrapped, so Android's screen reader may still
find them (F-T-033-784). Anything new that can lie over a screen needs the same.

`ApiClient.block` and `ApiClient.report`, and no other request, are waited for `SAFETY_ANSWER_LIMIT_MS` (30 s); then
they fail like a lost connection, the request runs on, and a later success is told through `ApiClient.lateSuccess`
(F-T-033-623). A lost answer does not show that nothing was stored, so the words claim neither (F-T-033-581). The box is
memory only, is emptied when a sign-out drain starts or the scope closes, and sends nothing by itself. "Calls off"
(`SettingsScreen`) and the consent toggle are not mounted today; their failed writes need the same before they are
switched on.

**A suspension (T-053).** Our server's 403 `{"error":"suspended"}` to any signed-in request is recognised in one place in
`ApiClient`, before the caller hears anything; the key stays. `AuthController` then suspends the scope: every owned object
is closed but those with `hold` (the box of reports), nothing new is made, and `App` shows one screen instead of
`SignedInApp`, which closes the socket. `GET /v1/account/status` alone says how the account stands: asked after the 403, on "Check again", at a return to the
app (while barred, or once per watch after 60 s, also after refusals, D-540), after a renewal (while barred), after an accepted events connection
is lost (0 to 10 s, never less than 60 s after the last question on this sign-in, either clock; a watch waiting longer
is put forward), or after the third refused connection (0 to 10 s, then every 5 to 7 minutes; a watch question that gets
no answer is retried once after 60 s before the 5 to 7 minutes). Never two watch questions
at once. An answer asked for before a connection was accepted opens or bars nothing. A *proof* is an `active` status
answer or an accepted events connection (whether barred or not); every signed-in request records the proof count when
sent. A 403 `suspended` from a request as new as the latest proof bars immediately. A 403 from an older request does
not bar and is not ignored: it immediately asks `GET /v1/account/status` with a new question (one status question at a
time, bypassing the 60 s watch floor). On no answer, that doubt check retries after 5 s and 15 s, then leaves the rest
to the watch; all timers stop on sign-out. Only `active` opens the app again,
with new objects and fresh reads; no answer and a server without the route change nothing.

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
4. **Events are hints.** Without a server revision (section 8), a live event is never written into `confirmed`.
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
- **Waits, for friendships, the open chat and what else is shown of other people** (`sync/joinedRefresh.ts`, D-533):
  - A return reads friendships and the open chat at once. A socket `open` reads them too, so they are read again when
    the connection opens after a return.
  - The rest (an open profile, the name on a report panel, requests, a search of one page) is read at a socket `open`.
    A return joins it with an `open` that comes within 2 s, and without a connection waits up to 5 s more. A return
    within 2 s after an `open` does not read the rest again.
  - A search list of more than one page, or with its next page under way, is left as it is until the next search.
  - A profile is also read when it is opened.
- **Waits of the connection** (`events/eventSocket.ts`): the first reconnection after a connection comes after 0.5 to
  6 s, later ones after waits that double from 2 s to 30 s (each between half and all of it), with an extra 0 to 5 s
  up to the third wait (1, 2, 4 s). A connection counts as stood after 10 s; one that closes sooner does not start the
  waits again. A return to the app starts the waits anew and shortens a longer wait to 0.5 to 6 s from the loss of an
  accepted connection (or from the last attempt if none was accepted), never below it, measured by the elapsed clock
  (`performance.now()`).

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
     not sent. Our server's 401 during the drain ends it at once and drops what is left. The scope's pinned client reports
     it to the scope before the reply reaches the resource, so the scope closes before any further pending entry is sent.
  4. The scope closes when the drain finishes or after `SIGN_OUT_DRAIN_MS` (5 s); later completions are dropped by the
     guard and start nothing. Once the drain settles or times out, `AuthController` sends `DELETE /v1/session` pinned
     to that session's token with a 5-second timeout (no-op `onUnauthorized`). The 10-second bound applies to the drain
     (5 s) and the DELETE (5 s) only; the phone's own storage (`SessionStore.clear`) has no deadline. Registration is
     shown only after cleanup AND drain + DELETE settle; a cleanup failure keeps its warning with retry, and any DELETE
     outcome other than 204 or the server's own 401 (body `unauthorized`) keeps an unconfirmed notice until `signedOut` is shown.
- **Our server's 401** outside sign-out closes the scope with no drain: the token is dead, pending entries are dropped.
- **Whose 401 (F-T-033-384, D-348):** a sign-in given up is an account lost, so only a 401 with our server's own body
  (`{"error":"unauthorized"}` and nothing else) ends it, on every signed-in request. The client reads the body before it
  reports anything, for at most 10 seconds. Any other 401 (a proxy's page, a network's login page, no body in time) signs
  nobody out: the request fails as `network`, and `AuthController.checkSignIn` asks our server through the renewal,
  due or not, under the renewal's limits (one at a time; not within 15 seconds of an unanswered attempt or an hour of a
  success).
- **How soon an ended sign-in ends:** at the first signed-in request or renewal whose 401 arrives intact. The event
  socket reads no status or close code and never ends a sign-in: the server closes it, and the app reconnects without
  success. With only the socket running, the app learns it from the next request (something the user does, or a screen
  that loads) or from the next renewal that is due, which a return to the app starts once fewer than 29 days are left
  (about a day after the last success). An app left in front and not touched sends neither, so there is no longest time
  for it; until a request is sent, nothing can be done with the ended sign-in either.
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
- **What cannot be understood is never dropped by itself (F-T-048-421, 422):** a stored sign-in that does not parse, or a
  cleanup record that does not parse while a sign-in is stored, fails the load: the person sees that the account cannot be
  opened, and only giving it up erases it. With no sign-in stored such a record waits until a save pins it. A field this
  build does not know is ignored in both.
- **Known limit (F-T-048-423):** Expo's Android secure store can report a save as done although the disk refused it. The
  app then shows no warning, and the sign-in is gone at the next start.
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
