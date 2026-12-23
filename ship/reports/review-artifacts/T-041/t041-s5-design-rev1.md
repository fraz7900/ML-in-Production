# T-041 S5: a call ends when it must, and a block looks like any other end

Design only, 2026-12-23. **Commits read:** server `d6e9ed55` (it contains `aa65f224` and `554886fd`), except the token route, `rooms/eligibility.ts`, `mint-precheck.ts` and `http.ts`, read at `b006ea5a`, and the timers in `app.ts`, read at `2dbed28d`. App and contract: `5c6cf724`. Line numbers belong to these commits. Paths are under `projects/yaarian/services/backend/src` unless they start with `app:` (`apps/mobile/src`) or `shared:` (`packages/shared/src`).

## 1. Recommendation
1. **A block ends a call by the code a person uses to end it.** One new function, `endLiveCall` in `calls/end.ts`, serves hang-up, cancel, decline and block. After a block an accepted call is `ended` with the event `call.ended` / `hangup`. A ringing call becomes `cancelled` if the caller blocked and `declined` if the callee blocked. The contract already promises exactly this for "unfriend" (`shared:friends.ts`, D-054, D-080), so no event, state or code is new. Only the database knows `blocked`.
2. **The token route answers an ended call before it looks at the two people**, for friend calls as S4b did for practice calls: same code, same statements, no waiting for the clean-up (F-T-041-701, 821). Every other refusal there reads `not_accepted` too.
3. **A small loop, every 3 seconds, ends each live call that may not go on**: a suspended, banned or closed account, a restriction, a switched-off kind, an unknown kind, or a block whose own transaction could not end the call. It is needed because nobody but the operator, by SQL, changes switches, restrictions and account status today: there is no route to hook into.
4. **The app keeps the name it has shown** until the call screen is gone (822).

No migration, no new package, no new event. `end_kind` stays as in 026.

## 2. Cause, kind and state
"By" is the person whose act or account ends the call. The first check is always the ordinary expiry (`expireCall`): a ring or a call whose time is over ends as today, whatever the cause.

| Cause | By | Friend, ringing: stored = event | Accepted: event `call.ended` with | `end_kind`, practice only | When |
|---|---|---|---|---|---|
| Hang-up, cancel, decline (today) | the person | `cancelled` / `declined` | `hangup` | `hangup` | in the request |
| **Block**, either direction | the blocker | caller blocks: `cancelled`; callee: `declined` | **`hangup`** (today `ended`) | **`blocked`** (today `lost`) | in the block's transaction; section 5 if the row is held |
| **Suspension, ban** | the suspended person | the same rule | **`hangup`** | **`staff`** | loop; at once when T-025 calls `endLiveCall` |
| **Account closed** (T-048) | the closed account | the same rule | **`hangup`** | **`hangup`**: their own act, their phone has already left | in the closing transaction; until then the loop |
| **Restriction for this kind** (`call_kind_restrictions`) | the restricted person | cannot occur: 026 allows only `practice`, `open` | **`hangup`** | **`staff`** | loop |
| **Kind switched off** | nobody | cannot occur: friend calls have no such switch | `ended` | **`staff`** | loop |
| Unknown kind, `open` | nobody | cannot occur | `ended` | **`staff`** | loop |
| **Email no longer confirmed** | - | not read for friend calls | goes on | - | no trigger now. Token and join refuse already. Whoever writes the first "unconfirm" calls `endLiveCall` with cause `staff` |
| Consent switched off | - | as today | goes on (D-147) | - | - |
| Time up; alone for 30 s (today) | nobody | `expired` | `ended` | `time_up`, `lost` | as today |

- Practice calls never ring (026, `calls_talk_stage_check`). Friend rows keep `ended_at` and `end_kind` NULL (S3 outline, line 37); for them the row in `blocks` is the record.
- Two causes at once: the first in the order block, account, restriction, switch, kind counts.
- The other person sees "The call ended.", "The call was cancelled." or "The call was declined.", as after the ordinary act. No text changes. After more than 30 s without the other phone it is "X is not connected. The call ended.", also as after a hang-up (`app:calls/CallController.ts`, `remoteEndReason`).
- `hangup` for a suspension, a restriction and a closed account is on purpose: T-048 3.5 wants a closing to look like a block, and nobody should read from the event that staff acted on the other person. `ended` for a switch is true and concerns no person.
- Nothing extra is told to the suspended or restricted person by the call.

## 3. What the other person can see around a block
"New" = not in D-345 or D-347. F = friend call, P = practice call.

| # | Place | Ordinary end | After a block, today | After S5 |
|---|---|---|---|---|
| 1 | Event, accepted call (F, P) | `call.ended` / `hangup` | `call.ended` / `ended` (786) | equal |
| 2 | Event and text while ringing (F) | `call.cancelled` or `call.declined` | `call.ended`, "The call ended." (D-345) | equal, by who blocked |
| 3 | **New:** `GET /v1/calls/:id` after a ring (F) | `cancelled`, `declined` | `ended`. A ring that was never accepted ends so **only** after a block: a certain sign, readable at any later time | equal |
| 4 | **New:** the action `end` on such a call (F) | 409 `conflict` | 200 with `ended` (`calls/terminal.ts`) | equal, follows from 3 |
| 5 | **New:** reply to `POST /v1/calls` when the block falls between its two transactions (F) | 201 with `declined` | 201 with `ended` | equal, follows from 3 |
| 6 | Token route: code (F) | 403 `not_accepted` | 403 `not_friends` (701) | equal |
| 7 | Token route: path and time (F) | waits for the call row, which the clean-up holds during its LiveKit requests | answered by the first plain read (701, 821) | equal: both by the first read |
| 8 | Token route (P) | plain read | plain read | equal since S4b |
| 9 | Name on the call screen (F) | the handle | can become "Your friend" (822) | equal: the shown name stays |
| 10 | Time of the event | queued after the commit, before the clean-up (`delivery.ts`, `dispatch`) | the same | equal; a test holds it |
| 11 | Repeated `end` after an accepted call | waits for the clean-up, 200 or 503 | the same path | equal |
| 12 | Pushes | none at a hang-up, cancel or decline; `call.missed` only when the ring runs out | none | equal |
| 13 | Join with a token still valid | the join check removes them | the same | equal; the log code differs, on the server only |
| 14 | Report with this `callId`, blocking back | 204 | 204 | equal |
| 15 | Own media: when the voice stops | their phone leaves first, then sends (`hangUp`) | the same order (`blockPeer`) | equal, except row 16 |

**What cannot be made equal, and whether that is acceptable**

| # | Place | Difference | Acceptable? |
|---|---|---|---|
| 16 | **New:** the blocker blocks on a second device, not on the phone in the call | the server's event can come before the voice stops, not after it | Yes. Needs two signed-in devices, lasts less than one network round trip, and a slow leave looks the same |
| 17 | Friend list, chat, consent, a new call: 404 | gone, as after an unfriend or a closed account | Yes, today's product. The call must not point at it: **no call event may cause a read of the friend list.** At `5c6cf724` none does (`call.ended` is named only in `CallController.ts`); a test keeps it so |
| 18 | **New:** practice, afterwards: profile 404, not in discovery | after a hang-up the person is still there | Yes, that is what a block is for. **Rule for the screens slice:** the call screen gets the name when the call starts and reads no profile when it ends. Otherwise the call would tell it at once |
| 19 | **New:** practice partners who are not friends are always "Your friend", because the name comes from the friend list alone | same for every end | No leak, but wrong. Goes to the screens slice with 784 |
| 20 | **New:** an open talk request, if the **asker** blocks | the other person reads `closed`; an asker's own cancel reads `cancelled` | Yes. `closed` early also means "the asker is in another call" (`shared:talk.ts:55-59`). S6 must not word it more exactly |
| 21 | A block whose request fails (no network) | the voice stops, the call ends after 30 s as `ended` | Yes, a hang-up without network does the same |
| 22 | A held call row (section 5) | up to a few seconds more until `call.ended` | Yes, a hang-up waits for the same row |

After S5 the call itself gives no sign that a hang-up, a cancel or a decline would not give. A person who then looks at the friend list can still conclude something, from the list and not from the call.

## 4. The code
**`calls/end.ts` (new).** `endLiveCall(db, deliver, services, call, now, { cause, by, closeRoom })`; the caller holds the pair keys (or an exclusive account key) and the call row.
1. `expireCall`. If the call is no longer live, return it.
2. Accepted: `finishCall(…, by ? "hangup" : "ended", cause)`.
3. Ringing: `UPDATE … SET state = by === callee ? 'declined' : 'cancelled' WHERE state = 'ringing' AND ring_expires_at > clock_timestamp()`, the clean-up row, the event. No row: `expireCall` again, as `calls/routes.ts:596-606` does today.
- The action route uses it for `end`, `decline` and `cancel`, so there is one writer of each ending, and equality is not kept by hand.
- `closeRoom`: `now` = `queueRoomCleanup` as today; `later` = `recordRoomCleanup` (`2dbed28d`), for the loop, which must not wait for LiveKit (D-318).
- `finishCall` keeps its default cause `lost`: a block may never fail because a cause is missing.
- "Unfriend" (T-027, not on the server yet) uses it with `by` = the unfriender and gets what its contract promises.

**`safety/routes.ts`.** Replaces the loop at `:55-65` by `endLiveCall(…, { cause: "blocked", by: me, closeRoom: "now" })`. Before it, in the same transaction, open talk requests of the pair become `withdrawn_block`, or `expired` if their time is over. Nothing writes such requests before S6; S6 adds the event and leaves out the recipient of a held one.

**Token route.**
- `mint-precheck.ts`: the early refusal of an ended practice call becomes one for every kind, **before** the session rule, friendship, consent and accounts: `cancelled`, `declined`, `ended` give 403 `not_accepted`; `expired` keeps `ring_expired` for friend calls (a ring that ran out, never a block).
- `eligibility.ts`, `roomRefusal`: every other reason answers `not_accepted` for friend calls too, with the reason only as `logCode`. Needed for the moment in section 5 in which a block stands and the call still lives. It also stops the route from telling a friend that consent was withdrawn. The app at `5c6cf724` treats every 403 alike.

**`calls/must-end.ts` (new), the loop.** Own timer every 3 s on the maintenance pool, never two passes at once, stopped in `onClose` like `ringTimer`.
1. One plain query lists at most 25 live calls that must end, with cause and `by`, in the order of section 2.
2. For each, one transaction (S3 outline, line 111): `lock_timeout` 2 s, `lockCall(…, live)`, then **the same query for this one id after the last wait**, then `endLiveCall(…, closeRoom: "later")`. A held row is skipped and comes again.
- One failing call does not stop the others. One fixed log code without ids if a pass fails.
- **Tried** on the project's Postgres with migrations 001 to 027, in a transaction that was rolled back: it finds a blocked ring, a blocked, a restricted and a suspended practice call with the right `by`; it leaves a healthy friend call and an expired restriction alone; with the switch off it finds the healthy practice call too, with nobody as `by`. All stored values of section 2 pass the checks of the tables, except `closed`, which needs T-048's migration.
- It does not look at email, consent or friendship.

**App.** `CallLayer.tsx`: a small pure function in `viewmodel/peerLabel.ts` keeps the last name found for this `peerId` while a call is shown; a missing friend never replaces it. A name found late still replaces "Your friend". The key is `peerId`, not `gen`, because `gen` moves on when the call ends.

## 5. Locks and their order
| Path | Order |
|---|---|
| Block | account keys shared, pair key **exclusive**, `blocks`, `friend_requests`, `friendships`, `consents`, `talk_requests`, call row, `room_cleanup`; commit; events; then LiveKit |
| Hang-up, token, join, the loops | account keys shared, pair key shared, call row, `room_cleanup` |
| Closing, suspension (T-048 3.4) | exclusive account key, `sessions`, `accounts`, then the call row as the last wait |
| Clean-up | call row (`NO KEY UPDATE`), `room_cleanup`; held during LiveKit requests; takes no key |

- **No circle:** whoever waits for a call row holds keys, and the only holder without keys, the clean-up, never asks for one. A person has at most one live call (027), so no transaction waits for two call rows.
- S6: `talk_requests` before the call, in the accept too.
- **The one bad wait.** For an *ended* call the clean-up holds the row, but the block looks only for live ones. When it repairs a stale room of a **live** call (`repairStaleRoom`), the block waits for LiveKit with the pair key held, up to the 12 s limit of a statement (`db.ts:16`), and then **fails completely, without a block**. S5c ends this: a savepoint and `lock_timeout` 2 s around the call part; if the row stays held, the block commits without it, the reply is 503 as today for an unfinished clean-up, and the loop ends the call. The app's second try gets 204. Until then, token, join and accept already refuse, because the block stands.

## 6. T-048
- **Closed accounts:** the closing transaction calls `endLiveCall` for O's one live call with cause `hangup`, `by` = O, `closeRoom: "later"`, after step 9 and inside its 5 seconds. Whichever of S5a and T-048 S3a comes second adds these lines. Before that the loop does it, because `closed` is not `active`. New places for the list in T-048 3.4: `must-end.ts` takes the shared key through `lockCall`; `end.ts` takes none.
- **If the call row is held** the closing does not fail: same savepoint, the loop follows.
- **One-direction block (4.2):** S5 looks only for a block between exactly the caller and the callee, in both directions, **never at "line-blocked"**: a live call between S and X counts as connected and goes on. X's block on the closed O finds no live call and needs nothing.
- **Copied blocks (4.1):** they point from or at a new account, which has no call. Nothing to do.
- **T-025** (suspend, ban) uses `lockAccountForStatus`, then `endLiveCall` with cause `staff`. S5 builds neither. Until then the end comes within about 3 s of the operator's SQL.

## 7. Old server, old app
- One server instance (M1), no migration: nothing runs side by side. After a rollback the old server knows all stored states; `blocked` and `staff` are in 026's list. Only the loop is missing.
- Old app, new server: gets only events and codes that it knows from ordinary ends.
- New app, old server: rows 1 to 7 stay visible. Calls are off, and stay off until S5 is merged (D-345).

## 8. Tests, red first
**The twin test (S5a, S5b).** Two fresh pairs, the same steps, one ended by the ordinary act and one by a block. Record all that the other person gets: events in order with their fields, pushes, `GET`, each of the four actions, token, report. Replace ids and times, compare the whole. For: friend ringing (caller blocks, callee blocks), friend accepted (both roles, both blockers), practice accepted (both). A wanted difference must be written down in the test.

| # | Test | Mutant that must turn it red |
|---|---|---|
| 1 | Twin test, events and `GET` | reason `ended` for a block; `cancelled` and `declined` swapped; ringing set to `ended` |
| 2 | `end_kind` per cause; friend rows stay NULL; the default stays `lost` | cause left out in the block |
| 3 | A ring past its time that is blocked gives `expired` and one `call.missed` | `expireCall` left out |
| 4 | Clean-up held at a barrier in LiveKit (assert that it was reached): the token reply arrives **while it is held**, after a hang-up and after a block; so does the event | early refusal only for `practice`; early refusal after the friendship check |
| 5 | Block committed between the token's first read and its locks: `not_accepted` | `roomRefusal` naming the reason again |
| 6 | Loop: each cause of section 2 with the right `by`; healthy call, past restriction, withdrawn consent, missing email go on | each line of the query removed; `ringing` left out |
| 7 | Loop: the cause disappears between list and lock (pause, clear, resume): the call goes on | second query left out |
| 8 | Loop: one row held: the others end in the same pass; LiveKit silent: the pass ends all the same | no `lock_timeout`; `closeRoom: "now"` |
| 9 | Block while the row is held: the block is stored, 503, second try 204, the loop ends the call as `blocked` | savepoint left out |
| 10 | Block against hang-up, accept, and end by the loop, 20 rounds each: one end, one event per person, no deadlock | - |
| 11 | App: friend leaves the list during the call and after its end: the name stays; next call with somebody else: their name | key left out; name kept for every peer |
| 12 | App: `call.ended`, `call.declined`, `call.cancelled` cause no request for friends or a profile | a resync added to the end of a call |

**Existing tests that change on purpose:** `backend.test.ts:714, 715, 768, 769` (at `5c6cf724`) expect `not_friends` from the token route; they become `not_accepted`. The builder lists any further one, and why, in the report. `lock-sites.ts` gets the two new files.

## 9. Slices
Lines with tests, estimated. Base: S3c, S4b, S4c and S4d merged.

| Slice | Content | Lines | After |
|---|---|---|---|
| S5-0 | Contract comments only, by the orchestrator: `safety.ts:11` (a block ends a ring as cancelled or declined, a call as a hang-up), `talk.ts:362` (closed accounts end a call; email does not) | 15 | - |
| S5a | `calls/end.ts`, action route, block, talk requests; tests 1, 2, 3, 10 | 380 | S5-0 |
| S5b | Token route; tests 4, 5, twin test with token | 240 | S5a |
| S5c | Loop and the held row; tests 6 to 9 | 400 | S5a |
| S5d | App: the name; tests 11, 12 | 130 | any time |

S5a to S5c touch critical paths: Opus and Astra each. S5b and S5c do not touch each other's files.

## 10. Not verified
- Nothing of the design was built. Only the loop's query and the stored values were run; `closed`, the locks, the savepoint and the timing are read, not tried.
- What the LiveKit client shows about **why** the other person left (own leave, removed, room deleted). If a phone leaves too late, the clean-up removes it, after a hang-up as after a block, so I expect no difference. The two-phone test (T-039) should look at it once.
- How long the clean-up takes when a switch ends many calls at once: phones leave by the event, but the rooms close in groups of 10 (`retryRoomCleanup`).
- The cost of the loop's query with thousands of live calls.
- The consent notice (`consent/notice.ts`) sends only while the pair is friends, unblocked and active, so it says nothing after a block. Read, not run; the twin test shows it.

## 11. Questions to the user
None.
