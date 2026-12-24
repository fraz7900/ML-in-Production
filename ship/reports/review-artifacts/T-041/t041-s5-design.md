# T-041 S5: a call ends when it must, and a block looks like any other end

Design only, revision 3, 2026-12-23 (checks: `s5-design-opus-r1/`, `s5-design-opus-r2/`; rulings D-363 to D-368). **Commits read:** server `d6e9ed55` (contains `aa65f224`), except the token route, `rooms/eligibility.ts`, `mint-precheck.ts` and `http.ts`, read at `b006ea5a`, the timers in `app.ts`, read at `2dbed28d`, and the holders of call rows, also searched at `554886fd` and `8a3c91e3`. App and contract: `5c6cf724`. Line numbers belong to these commits. Paths are under `projects/yaarian/services/backend/src` unless they start with `app:` (`apps/mobile/src`) or `shared:` (`packages/shared/src`).

## 1. Recommendation
1. **A block ends a call by the code a person uses to end it.** One new function, `endLiveCall` in `calls/end.ts`, serves hang-up, cancel, decline and block. After a block an accepted call is `ended` with the event `call.ended` / `hangup`. A ringing call becomes `cancelled` if the caller blocked and `declined` if the callee blocked. The contract already promises exactly this for "unfriend" (`shared:friends.ts`, D-054, D-080), so no event, state or code is new. Only the database knows `blocked`.
2. **The token route answers an ended call before it looks at the two people**, for friend calls as S4b did for practice calls: same code, same statements, no waiting for the clean-up (F-T-041-701, 821). Every other refusal there reads `not_accepted` too.
3. **A small loop, every 3 seconds, ends each live call that may not go on**: a suspended, banned or closed account, a missing adult declaration, a restriction, a switched-off kind, or a block or closing that found the call row held. It is needed because nobody but the operator, by SQL, changes switches, restrictions and account status today: there is no route to hook into.
4. **A block never waits for LiveKit to be stored.** It skips a held call row and leaves that call to the loop (section 5).
5. **The app keeps the name it has shown** until the call screen is gone (822).

No migration, no new package, no new event. `end_kind` stays as in 026. **S5 replaces sections 1.1, 1.2 and 4 (token order) of `docs/finish-on-ineligibility.md`**; T-025 and T-027 use `endLiveCall`, and S5a puts a note at the top of that file.

## 2. Cause, kind and state
"By" is the person whose act or account ends the call. The first check is always the ordinary expiry (`expireCall`): a ring or a call whose time is over ends as today, whatever the cause.

| Cause | By | Friend, ringing: stored = event | Accepted: event `call.ended` with | `end_kind`, practice only | When |
|---|---|---|---|---|---|
| Hang-up, cancel, decline (today) | the person | `cancelled` / `declined` | `hangup` | `hangup` | in the request |
| **Block**, either direction | the blocker | caller blocks: `cancelled`; callee: `declined` | **`hangup`** (today `ended`) | **`blocked`** (today `lost`) | in the block's transaction; loop if the row is held |
| **Account closed** (T-048) | the closed account | the same rule | **`hangup`** | **`hangup`**: their own act, their phone has already left | in the closing transaction; loop if the row is held |
| **Suspension, ban, `declared_adult` false, restriction** (026 has restrictions for `practice` and `open` only) | the person concerned | the same rule | **`hangup`** | **`staff`** | loop; at once when T-025 calls `endLiveCall` |
| **Kind switched off** (`practice`) | nobody | cannot occur: friend calls have no such switch | `ended` | **`staff`** | loop |
| `open`, unknown kind | nobody | cannot occur | `ended` | `lost`: ends through `expireCall`, whose deadline for it is 0 | maintenance pass, as today |
| **Email no longer confirmed** | - | not read for friend calls | goes on | - | no trigger now. Token and join refuse already. Whoever writes the first "unconfirm" calls `endLiveCall` with cause `staff` |
| Consent switched off | - | as today | goes on (D-147) | - | - |
| Time up; alone for 30 s (today) | nobody | `expired` | `ended` | `time_up`, `lost` | as today |

- **Staff causes (D-364 answered (a), D-379): as if the person concerned had hung up, cancelled or declined;** `end_kind` stays `staff`. This changes D-054.
- Practice calls never ring (026, `calls_talk_stage_check`).
- Friend rows keep `ended_at` and `end_kind` NULL. So staff cannot see that a block ended a friend call, nor when. Accepted until the staff tool exists (D-363).
- Two causes at once: the first in the order block, account, restriction, switch counts. One row for each call; if both people fit, the caller counts.
- The other person sees "The call ended.", "The call was cancelled." or "The call was declined.", as after the ordinary act. No text changes. After more than 30 s without the other phone it is "X is not connected. The call ended.", also as after a hang-up (`app:calls/CallController.ts`, `remoteEndReason`).
- Nothing extra is told to the suspended or restricted person by the call.

## 3. What the other person can see around a block
"New" = not in D-345 or D-347. F = friend call, P = practice call.

| # | Place | Ordinary end | After a block, today | After S5 |
|---|---|---|---|---|
| 1 | Event, accepted call (F, P) | `call.ended` / `hangup` | `call.ended` / `ended` (786) | equal |
| 2 | Event and text while ringing (F) | `call.cancelled` or `call.declined` | `call.ended`, "The call ended." (D-345) | equal, by who blocked |
| 3 | **New:** `GET /v1/calls/:id` after a ring (F) | `cancelled`, `declined` | `ended`. A ring that was never accepted ends so **only** after a block: a certain sign, readable at any later time | equal |
| 4 | **New:** the action `end` on such a call (F) | 409 `conflict` | 200 with `ended` (`calls/terminal.ts`) | equal, follows from 3 |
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
| 5 | **New:** reply to `POST /v1/calls` when the block falls between its two transactions (F) | 201 with `declined` (today `ended`), without a ring. No ordinary act can give that | Yes. A window of a few milliseconds that nobody can bring about on purpose; the screen shows the ordinary text |
| 16 | **New:** the blocker blocks on a second device, not on the phone in the call | the server's event can come before the voice stops. LiveKit's message names the reason somebody left, and it can read "removed" instead of "left" | Yes. Needs two signed-in devices, and the app does not show the reason; it is in the phone's traffic only. The same message can appear after a suspension |
| 17 | Friend list, chat, consent, a new call: 404 | gone, as after an unfriend or a closed account | Yes, today's product. The call must not point at it: **no call event may cause a read of the friend list.** At `5c6cf724` none does (`call.ended` is named only in `CallController.ts`); a test keeps it so |
| 18 | **New:** practice, afterwards: profile 404, not in discovery | after a hang-up the person is still there | Yes, that is what a block is for. **Rule for the screens slice:** the call screen gets the name when the call starts and reads no profile when it ends |
| 19 | **New:** practice partners who are not friends are always "Your friend", because the name comes from the friend list alone | same for every end | No leak, but wrong. Goes to the screens slice with 784 |
| 20 | **New:** an open talk request, if the **asker** blocks | the other person reads `closed`; an asker's own cancel reads `cancelled` | Yes. `closed` early also means "the asker is in another call" (`shared:talk.ts:55-59`). S6 must not word it more exactly |
| 21 | A block whose request fails (no network) | the voice stops, the call ends after 30 s as `ended` | Yes, a hang-up without network does the same |
| 22 | The clean-up holds the row of the live call (section 5) | the voice has stopped; `GET` still says `accepted`, the token is refused; `call.ended` comes with the loop, usually within about 10 s, by my estimate up to about 20 s while LiveKit stays that slow | Yes. A hang-up waits for the same row, up to about 6 s. Rare: only while a stale room is repaired |
| 23 | **New:** practice, an open friend request between the two (985) | it reads `declined` or `cancelled` at the same moment as the end of the call | Yes (D-363). Each is an ordinary act of the same person, and a block has to end the request. **Rule for the screens slice:** no notice about a friend request while a call screen is open or has just closed |

Apart from this second table, the call gives no sign that a hang-up, a cancel or a decline would not give. A person who then looks at the friend list can still conclude something, from the list and not from the call.

## 4. The code
**`calls/end.ts` (new).** `endLiveCall(db, deliver, services, call, now, { cause, by, closeRoom })`; the caller holds the pair keys (or an exclusive account key) and the call row.
1. `expireCall`. If the call is no longer live, return it.
2. Accepted: `finishCall(…, by ? "hangup" : "ended", cause)`.
3. Ringing: `UPDATE … SET state = … WHERE state = 'ringing' AND ring_expires_at > clock_timestamp()`, the clean-up row, the event. The state is `declined` if `by` is the callee, `cancelled` if the caller, `ended` if nobody. No row: `expireCall` again, as `calls/routes.ts:596-606` does today.
- For a staff cause the person concerned is `by`.
- The action route uses the function for `end`, `decline` and `cancel`, so there is one writer of each ending, and equality is not kept by hand.
- `closeRoom`: `now` = `queueRoomCleanup` as today; `later` = `recordRoomCleanup` (`2dbed28d`). It goes through `expireCall` and `finishCall`; with `later` no path of `endLiveCall` queues a clean-up behind the commit (D-318).
- `finishCall` keeps its default cause `lost`: a block may never fail because a cause is missing.

**`safety/routes.ts`.** Replaces the loop at `:55-65` by `endLiveCall(…, { cause: "blocked", by: me, closeRoom: "now" })`. Before it, in the same transaction, open talk requests of the pair become `withdrawn_block`, or `expired` if their time is over. Nothing writes such requests before S6; S6 adds the event and leaves out the recipient of a held one.

**Token route and accept.**
- `mint-precheck.ts`: the early refusal of an ended practice call becomes one for every kind, **before** the session rule, friendship, consent and accounts: `cancelled`, `declined`, `ended` give 403 `not_accepted`; `expired` keeps `ring_expired` for friend calls (a ring that ran out, never a block).
- `eligibility.ts`, `roomRefusal`: every other reason answers `not_accepted` for friend calls too, with the reason only as `logCode`. It also stops the route from telling a friend that consent was withdrawn. The app at `5c6cf724` treats every 403 alike.
- `calls/routes.ts:591`: in the accept, a refusal because of the other person or the pair answers 409 `not_accepted`, one word for every reason; the reason goes into `logCode` only. The callee's own settings (`receiving_off`, `quiet_hours`) stay named. The app shows "This call can't continue." at once. **Not `conflict` (995):** the app then reads the call again and waits, and withdrawn consent does not end a ring, so the screen would say "Connecting…" until the ring runs out.

**`calls/must-end.ts` (new), the loop.** Own timer every 3 s on the maintenance pool, never two passes at once. It stops like the 30-second loop at `8a3c91e3`: no new call after close.
1. One plain query lists at most 25 live calls that must end, one row for each. The list goes on after the last id tried and starts again at the end, so 25 calls that fail cannot keep a 26th out.
2. For each, one transaction (S3 outline, line 111): `lock_timeout` 250 ms, `lockCall(…, live)`, then **the same query for this one id after the last wait**, then `endLiveCall(…, closeRoom: "later")`. **Cause and `by` come from this second query.** A held row is skipped and comes again.
- One failing call does not stop the others. One fixed log code without ids if a pass fails.
- **Tried** on the project's Postgres with migrations 001 to 027, in a transaction that was rolled back: it finds a blocked ring, a blocked, a restricted and a suspended practice call with the right person; it leaves a healthy friend call and an expired restriction alone; with the switch off it finds the healthy practice call too. `declared_adult`, the cursor and `closed` (needs T-048's migration) came later and were not tried.
- It does not look at email, consent or friendship.

**App.** `CallLayer.tsx`: a small pure function in `viewmodel/peerLabel.ts` keeps the last name found for this `peerId` while a call is shown; a missing friend never replaces it. A name found late still replaces "Your friend". The key is `peerId`, not `gen`, because `gen` moves on when the call ends.

## 5. Locks and their order
| Path | Order |
|---|---|
| Block | account keys shared, pair key **exclusive**, `blocks`, `friend_requests`, `friendships`, `consents`, `talk_requests`, call row (**skipped if held**), `room_cleanup`; commit; events; then LiveKit |
| Hang-up, token, join, the loops | account keys shared, pair key shared, call row, `room_cleanup` |
| Closing, suspension (T-048 3.4) | exclusive account key, `sessions`, `accounts`, then the call row (**skipped if held**) |
| Clean-up | call row (`NO KEY UPDATE`), `room_cleanup`; held during LiveKit requests; takes no key |

**Who can hold the row of a live call while the block has the pair key exclusive?** Everybody who goes through `lockCall`, the join check, a new call and a consent write hold the pair key too, so they are finished or have not begun. Without the key there are four:

| Holder | What the block's skip means |
|---|---|
| Repair of a stale room (`cleanRoom`, `repairStaleRoom`) | the long one; the loop ends the call |
| Clean-up of a call that still rings (a join event for it) | at most about 8 s, hardly reachable; the loop ends the ring |
| Ring sweep | it holds only rings whose time is over: they become `expired`, as after any ring |
| Repeated `end` (`calls/terminal.ts`) | only ended calls, which the block does not look for |

The foreign keys to `calls` add none: rows in `room_cleanup`, `room_provisioning` and `call_participants` are inserted only by somebody who already holds the call row.

**The block therefore reads its live call with `FOR UPDATE SKIP LOCKED`, like the closing: no savepoint, no time limit, and 204 although the row is held.** It is simpler, stores the block at once, and is the more honest reply: 204 says "this person is blocked", which is true, while the app answers a 503 with "Couldn't block this person" (`app:viewmodel/block.ts`), which would be false. Nothing is lost for the blocker: their phone has left the call before the request, another device of theirs leaves at `block.applied`, and token, join and accept refuse from the commit on.
- The 503 for an *ended* call whose room is not yet closed (`safety/routes.ts:69`) stays as on main. It has the same false text in the app; not part of S5.

**The repair gets a limit (981).** The block still waits for the pair key while somebody else, for example the other person's hang-up, holds it and waits for the row. So: every clean-up or repair of a call that is still live starts no new request later than about 4 seconds after the row was taken; it then postpones itself and commits. The server learns that it has the row only from the database's reply, so it counts from that reply, a probe for a pending record included, and stops 3.5 s after it (4 s less 0.5 s for a slow reply, F-T-041-1361); it asks after the signing of each request (F-T-041-1362). Known limit, not repaired (F-T-041-1364, older than S5c2): a token request for the pair's previous, ended call takes the pair key and can wait behind that old call's clean-up, which has no such limit, so a block of the new call can be held up for about 10 s; on the list before calls are switched on. So the row is free after at most about 6 s, and everybody who waits for it or for the pair key gets through within the 12 s of a statement (`db.ts:16`). The price: a repair needs up to five answers in a row, so with answers slower than about 1.2 s it never reaches `DeleteRoom` and starts again each time. Then the token stays 503, the known alert is raised, and the call ends by the 30-second loop or by hand. Accepted: with such a LiveKit the call is lost anyway.

- **No circle:** whoever waits for a call row holds keys. The holders without keys never ask for one: the clean-up holds one call; the ring sweep takes its rows with `SKIP LOCKED` and then touches only clean-up rows of its own calls; the repeated `end` waits for one row and holds nothing. A person has at most one live call (027), so no transaction waits for two call rows. The check ran 833 mixed rounds without a deadlock.
- S6: `talk_requests` before the call, in the accept too. S6's review runs test 10 again with open talk requests.

## 6. T-048
- **Closed accounts:** after step 9 the closing reads O's one live call with `FOR UPDATE SKIP LOCKED`, without a savepoint, and calls `endLiveCall` with cause `hangup`, `by` = O, `closeRoom: "later"`. If the row is held, the loop ends the call. S5c1 adds these lines (D-365), because T-048 S3a comes first. Its test, inside the real 5-second helper with a held row: 201, the account closed, the call still live, then ended by the loop.
- For the list in T-048 3.4: `must-end.ts` takes the shared key through `lockCall`; `end.ts` takes none.
- **One-direction block (4.2):** S5 looks only for a block between exactly the caller and the callee, in both directions, **never at "line-blocked"**: a live call between S and X counts as connected and goes on. X's block on the closed O finds no live call and needs nothing.
- **Copied blocks (4.1):** they point from or at a new account, which has no call. Nothing to do.
- **T-025** (suspend, ban) uses `lockAccountForStatus`, then the same skipping read and `endLiveCall` with cause `staff`. S5 builds neither. Until then the end comes within about 3 s of the operator's SQL. A suspended person gets no event (F-T-025-203); their phone is removed by the clean-up.

## 7. Old server, old app
- One server instance (M1), no migration: nothing runs side by side. After a rollback the old server knows all stored states; `blocked` and `staff` are in 026's list. Only the loop is missing.
- Old app, new server: gets only events and codes that it knows from ordinary ends.
- New app, old server: rows 1 to 7 stay visible. Calls are off, and stay off until S5 is merged (D-345).

## 8. Tests, red first
**The twin test (S5a, S5b).** Two fresh pairs, the same steps, one ended by the ordinary act and one by a block. Record all that the other person gets: events in order with their fields, pushes, `GET`, each of the four actions, token, report. Replace ids and times, compare the whole. For: friend ringing (caller blocks, callee blocks), friend accepted (both roles, both blockers), practice accepted (both), and practice accepted with an open friend request in each direction. A wanted difference (row 23) is written down in the test.

| # | Test | Mutant that must turn it red |
|---|---|---|
| 1 | Twin test, events and `GET` | reason `ended` for a block; `cancelled` and `declined` swapped; ringing set to `ended` |
| 2 | `end_kind` per cause; friend rows stay NULL; the default stays `lost`; staff causes, ringing and accepted, for both values of `STAFF_END` | cause left out in the block; `STAFF_END` ignored while ringing |
| 3 | A ring past its time that is blocked gives `expired` and one `call.missed` | `expireCall` left out |
| 4 | Clean-up held at a barrier in LiveKit (assert that it was reached): the token reply arrives **while it is held**, after a hang-up and after a block; so does the event | early refusal only for `practice`; early refusal after the friendship check |
| 5 | A cause stands and the call still lives (block, suspension and withdrawn consent, written by SQL in S5b): token 403 `not_accepted`; accept of a ring: 409 `not_accepted`, one and the same reply for every reason. App: that reply ends the screen at once | `roomRefusal` or the accept naming the reason again; `conflict` instead |
| 6 | Loop: each cause of section 2 with the right person; both blocked each other: one row, the caller counts; healthy call, past restriction, withdrawn consent, missing email go on | each line of the query removed; `ringing` left out; a plain join on `blocks` |
| 7 | Loop: the cause disappears between list and lock: the call goes on. It changes: the second one counts | second query left out, or its answer not used |
| 8 | Loop: one row held: the others end in the same pass; LiveKit silent, **also for a call whose time is over**: the pass ends all the same; 25 calls that fail do not keep a 26th out; after close no new call is begun | no `lock_timeout`; `closeRoom` not passed to `expireCall`; cursor left out |
| 9 | Block while a repair holds the row, (a) nobody else waits, (b) **the other person's hang-up already waits**: 204, the block is stored. (a) at once, and the loop ends the call (`blocked` can only be seen on a practice call; a friend call for the state and the event); (b) after at most about 6 s, with LiveKit answers just under 2 s | `SKIP LOCKED` left out (a); the 4-second rule left out (b) |
| 10 | Block beside hang-up, accept, loop, ring sweep, clean-up, a closing and a third person's call, 20 rounds each: one end, one event per person, no deadlock. The detector is checked with a deliberate deadlock | - |
| 11 | App: friend leaves the list during the call and after its end: the name stays; next call with somebody else: their name | key left out; name kept for every peer |
| 12 | App: `call.ended`, `call.declined`, `call.cancelled` cause no request for friends or a profile | a resync added to the end of a call |
| 13 | Connections: healthy joins with three maintenance connections, one long clean-up, both loops on held rows: no join stays undecided. If it fails, the pool gets 5 | - (a measurement; `review-e6.ts` is written for it) |

**Existing tests that change on purpose (S5b; lines at `b006ea5a`).** `backend.test.ts:710` (`no_mutual_consent`), `:2013-2022` (`not_warmed_up`, `no_mutual_consent`, `not_adult`, `suspended`), `:2032` (`blocked`), `rooms-s4.test.ts:269` (`not_warmed_up`), and the four with `not_friends` (`backend.test.ts:714, 715, 768, 769` at `5c6cf724`). These tests expect `not_accepted` in the reply AND the exact old reason as the error code in the captured log line; a test that loses its reason counts as weakened. The builder lists those that name a reason of the accept, and any further one, in the report. `lock-sites.ts` gets the two new files.

## 9. Slices
Lines with tests, estimated. Base: S3c, S4b, S4c and S4d merged.

| Slice | Content | Lines | Waits for |
|---|---|---|---|
| S5-0 | Contract comments only, by the orchestrator: `safety.ts:11` (a block ends a ring as cancelled or declined, a call as a hang-up), `talk.ts:362` (closed accounts and a missing adult declaration end a call; email does not) | 15 | - |
| S5a | `calls/end.ts` with `STAFF_END`, `closeRoom` through `expireCall` and `finishCall`, action route, block (row read as today), talk requests, note in `finish-on-ineligibility.md`; tests 1, 2, 3, 10 without loop and closing | 400 | S5-0 |
| S5b | Token route and accept; tests 4, 5, twin test with token, the changed tests | 320 | S5a |
| S5c1 | The loop; tests 6, 7, 8, 13, loop added to 10 | 400 | S5a |
| S5c2 | The held row: `SKIP LOCKED` in the block, the 4-second rule in `rooms/media.ts`; test 9 | 180 | S5c1: without the loop nobody ends a skipped call |
| S5d | App: the name; tests 11, 12 | 130 | - |

No slice waits for D-364. S5a to S5c2 touch critical paths: Opus and Astra each. S5b and S5c1 can be built side by side. The closing joins test 10 with T-048 S3a.

## 10. Not verified
- Nothing of the design is built. The check ran a prototype with the real server code: events, `GET`, actions and report after a block, the locks, the closing with `SKIP LOCKED` (519 of 519 committed), the block with `SKIP LOCKED` and the 4-second rule (with answers of 1.9 s: stored after 0.2 s, or 5.8 s if a hang-up already waits; a blocked call stays live for 2.5 to 13.2 s, at worst about 25 s), and 1363 mixed rounds without a deadlock. **Not run by anybody:** the token route, the accept on the server, `talk_requests` before the call, `STAFF_END` (a), many held rows at once.
- The connections of the maintenance pool (arithmetic only): test 13.
- **To measure once with a real LiveKit 1.14.1 and two participants:** the reason that the second one receives after an own leave, after `RemoveParticipant` and after `DeleteRoom`, and whether the clean-up overtakes the phone. Read in the client's types only.
- How long the clean-up takes when a switch ends many calls at once: phones leave by the event, but the rooms close in groups of 10 (`retryRoomCleanup`).
- The cost of the loop's query with thousands of live calls.
- The consent notice (`consent/notice.ts`) sends only while the pair is friends, unblocked and active, so it says nothing after a block. Read, not run; the twin test shows it.

## 11. Questions to the user
None. D-364 is answered (a), D-379. the suspended phone does not leave by itself, so LiveKit's message can read "removed" (row 16).
