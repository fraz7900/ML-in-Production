# T-041 S6: asking somebody for a practice call, and the call that starts from it (server)

Design only, **revision 4**, 2026-12-23. **[R4] marks what changed against revision 3**; its own marks [1261] to [1278] are gone, their rules stand. **Commit read: `939b2efc`** (contains all that revision 3 read), and two later changes that are not in it: the loop of `9750a987`, and S5c3d `6775f04e` (its server files only as a diff). [R4] Server paths are under `projects/yaarian/services/backend/src`, `app:` is `apps/mobile/src`, `shared:` is `packages/shared/src`. A = the person who asks, B = the person asked. **(T)** = tried in SQL (section 13); the rest is read, not run.

**What changed [R4]**

| Place | Change |
|---|---|
| 1.4, 4, 14 | No push (D-409 a) and the sentence for a barred person (D-407 a) are settled |
| 5 | Asking oneself: 400 `invalid_request` (D-430). Repeated accept also tries the room again |
| 5, 9 | The sign-in of the person who acts is read again after the last wait, as the token route now does |
| 9, Locks | Compared with the real block, closing and both loops. The order holds. Two sentences were not exact: what a transaction may still do after it ended a call, and what the closing takes |
| 10 | The request sweep runs although the ring sweep failed (D-430). `USED` needs **no** change: whoever asks or is asked has a saved profile, and that already counts |
| 3, 11 | "End" can answer 503 while a room is being cleaned up: what that means here |
| 11 | One list for the switch, in plain words; new slice S6f for deleting old requests |
| 13 | Sizes, order, base; is S6-0 complete? |

## 1. Recommendation
1. **Two kinds of "no" for A, not nine.** If A cannot see B's profile (blocked, closed, suspended, signed out, unknown, no saved profile), or the language is not in it: 409 `not_available` at once, **whatever else is true of B**. A learns nothing that the profile does not say. If A *can* see B, but B cannot or does not want to be asked now (in a call, receiving off, quiet hours, barred, email not confirmed, five open requests), the request is **stored but never shown to B** (`held`, as in T-048 S4) and runs out. A sees what A sees when B just does not answer.
2. **One open request for each asker**, held by a unique index, so nobody can ask ten people at once.
3. **The accept is one transaction**: take the request, then insert the call as `accepted`; the INSERT is the last statement that can wait. 027 decides if either person is in another call.
4. **No push in the first version, 60 seconds** (D-409 a). [R4] Requests reach only an open app.
5. **Contract:** two events, five words, one fact, one read of the own state. No word tells A more about B than `closed`.
6. Six slices after the contract, and two more before the switch. [R4] `talk/**` becomes a critical path; it is not one today.

## 2. States of a request
A request changes once (guard of 026).

| Stored | Who or what | A reads | B reads (never if held) |
|---|---|---|---|
| `pending`, also when its time is over and no end is stored yet (normally about a second) | created | `pending` | `pending` |
| `accepted` | B accepts | `accepted` + `callId` | the same |
| `cancelled` | A cancels | `cancelled` | `cancelled` |
| `declined` | B says "not now" | `closed` | `closed` |
| `expired` | sweep, or the next write that meets it | `closed` | `closed` |
| `withdrawn_call` | sweep: A or B is in an accepted call (section 10) | `closed` | `closed` |
| `withdrawn_block` | block, in either direction | `closed` | `closed` |
| **`withdrawn_closed` (new)** | A's or B's account is closed (T-048); a word of its own, so that staff do not read a closing as a block | `closed` | `closed` |
| `withdrawn_staff`, `withdrawn_switch` | nobody in S6: the accept refuses at once and the request runs out; T-025 may use the first | `closed` | `closed` |

**The server says `closed` only of a stored end.** An accept that took its time before `expiresAt` may commit after it; a read in between says `pending`, then `accepted`. So nobody reads `closed` and then gets a call.

## 3. What A sees
"Seen" = B gets the card.

| Case | Reply to A | B | Then, for A | Ask B again |
|---|---|---|---|---|
| B says "not now" | 201 | seen | `closed` when B taps | yes, within the limit |
| B does not answer | 201 | seen | `closed` when it has run out | the same |
| **Hidden reasons:** B in a call or being rung; receiving off; quiet hours; barred; email not confirmed; five open requests; A blocked B's *old, closed* account | 201 | **held** | `closed` when it has run out | the same |
| B blocked A's *old, closed* account (A is line-blocked, T-048 4.2); blocked, closed, suspended, banned, unknown, not adult, no saved profile, no sign-in (stranger); also together with any hidden reason | 409 `not_available` | nothing | profile 404 | 409 |
| The language is not in B's profile; also together with any hidden reason | 409 `not_available` | nothing | public in the profile | 409 |
| B is a **friend** without a sign-in | 201 | seen by nobody | `closed` when it has run out | yes. A 409 would tell a friend of the sign-out (T-048 5) |
| B blocks A, or closes the account, while the request is open | - | card goes | `closed` at that moment, as "not now" | 409; profile 404, as after any block |
| B enters another call while it is open, held or not | - | card goes | `closed` within about a second | yes |
| The server was restarted | - | - | `pending` until the first sweep has stored the end | yes |

- **One text for every row**, and the same next step: "No practice call this time. {name} may be busy." Never "declined", "offline" or "in a call". While waiting: "If {name} is free, they can answer within a minute." That is true for a held request too.
- **The app's clock never ends a request.** The length is `expiresAt` minus `createdAt`, counted from the arrival of the reply, the event or the list, never against the phone's clock. When it is over, the waiting text stays; the app reads the request about 2 s later, and every 2 s after that, until the server says something else than `pending`. B's card stays as long; a late tap gets `conflict`.
- **A late yes:** if A is still on the waiting screen, `accepted` counts and A joins. The app remembers its own request and whether it has joined the call. It ends the call at once only if this app sent the request, left or cancelled it, and **never joined**. An app that starts anew during a call it had joined goes on as today; another phone of A's never ends the call by itself.
- **That "End" can answer 503** until the room is cleaned up, about a second (D-444). The call is over all the same: the app shows nothing of it and does not wait for it. A may ask somebody else at once, because "in a call" goes by the state of the call and not by its room. [R4]
- **No network:** "No connection. Trying again.", never that there was no call. If A leaves the screen, the app sends the cancel as soon as it can; until then a yes can still make a call, which A does not join and the 30-second loop ends (D-302).
- **What still shows:** an end before `expiresAt` was not simply missed (accepted in the contract, `shared:talk.ts:55-59`). It fits "not now", a block and another call alike.
- **Why not 409 for a busy B:** the profile is visible, so 409 would mean "in a call, or barred, or no email, or quiet hours". Someone who asks each minute could read off when B is on the phone and when B sleeps.
- **The price:** A waits up to a minute for somebody who was never asked, and can cancel at any time. B learns the own reason from `GET /v1/me/practice` ("Confirm your email to be asked").
- **Time:** one statement always reads all facts, so no reason is quicker than another. Shown and held take the same statements; the difference is a delivery after the commit.
- **Two people ask each other at the same moment:** the second gets 409 `conflict`, reads the list, finds the other's request and can accept it with one tap. The server never turns two requests into a call: that would start one without the tap of the person asked.
- **If A's request is held and B now asks A,** B does not know of A's, so it must not get in B's way: the pair index counts visible requests only (T). A can then guess that B had not seen A's. Accepted: only B's own act brings it about, and never for a block, because a line-blocked person cannot ask.

**What B sees:** the card with A's id, language and prompt; the name comes from A's profile, read when the card appears. B never learns that a request was held, that A was barred, or how often A asked.

## 4. No push, quiet hours, 60 seconds
- **No push** (D-409 a; the sentence in `PROJECT.md` waits as `c8ed18fe` for the user's merge). [R4] In 60 s few people see a push, unlock, open the app and decide. B can only answer with the app open, so with few users most requests to strangers will run out. The server must not help by saying who is online; that is open-to-talk, where B switches it on (D-250, D-251).
- **60 seconds are right without a push; with one I would take 180**, in the same change. The states stay as they are: one `delivery.standard` to B under the same condition as the event.
- **A later push has to ask when it goes out**, as "missed call" does now (`calls/routes.ts`, `expired`): B's account not closed, the request still open and not held; through `pushPool` (`delivery.ts`, S5c3d `6775f04e`; `939b2efc` still asks on the requests' pool). [R4] Today nothing in asking, accepting or withdrawing sends a push, so D-444 changes nothing in S6.
- **Quiet hours and "receiving off" hold a stranger's request**, also while B uses the app: when a friend may not ring, a stranger may not ask. VoIP: never (026, `calls_talk_stage_check`).

## 5. Routes
New folder `talk/`: `routes.ts`, `facts.ts`, `end.ts` (block, closing, sweep). Every reply `cache-control: private, no-store`. All: 400 `invalid_request`, 401 `unauthorized` (no sign-in, or not active), 429, 503 as today.

| Route | Reply | Refusals, in this order |
|---|---|---|
| `POST /v1/talk-requests` `TalkRequestCreate` | 201 `TalkRequest`; **repeat with the same key and choice: 200, the request as it is now** | **400 for asking oneself, before the database is read (D-430)** [R4]; 409 `conflict` same key, other choice. A's own state: 409 `practice_off` (switched off, or A barred); 409 `email_not_confirmed`; 400 no saved profile, or the language is not in it; 409 `conflict` (A in a call, A has an open request, or B's visible request to A is open); 429 `day_limit`, then 429 `person_limit`. Then B: 409 `not_available` |
| `GET /v1/talk-requests` | `{ items }`: open ones that I may see, and an accepted one whose call still runs | - . No list of past requests: nobody can look up who said no |
| `GET /v1/talk-requests/:id` | `TalkRequest` in any state | 404 for a stranger, an unknown id, and the recipient of a held one |
| `GET /v1/me/practice` | `{ state }`: `ready`, or the first of `practice_off`, `email_not_confirmed` | Nothing about others or held requests. One function decides it here, at the create and at the accept |
| `POST …/:id/actions` `accept` | 200 `TalkCallView` | 404 as above, or not the recipient; 409 `conflict` (closed, run out, B in a call, other session); 409 `practice_off`, `email_not_confirmed` (B's own); 409 `not_available` (A or the pair, one word for all); 503 room not ready |
| `decline` (B), `cancel` (A) | 200 `TalkRequest`; the same person's repeat gives 200 again | 404; 409 `conflict` if it ended in another way, or its time is over: then the action stores `expired` |

- **`practice_off` is one word for "switched off" and "barred"**; the app's sentence for it is the user's: "Practice calls are not available to you right now." (D-407 a) [R4]
- After `conflict` the app reads the list or the request and shows what is there. The refusal reason goes into `logCode` only, never with ids.
- **Repeated accept:** no lock on the request. `lockCall(id, me, live)`, `isAcceptingSession`, `roomDecision("token")`; the same call while it runs, **and `prepareRoom` again if its room is not ready, so that a 503 can be repeated** [R4]; afterwards or from another session 409 `conflict`.

### Limits
Today: only limits for each minute (`limits.ts:7-9`), 026's one open request for each pair, and three used accounts in 30 days (`auth/replace.ts:107`). Missing; all numbers are assumptions:

| Limit | Number | Where | Beyond it |
|---|---|---|---|
| Creates, actions for each person and minute | 10, 30 | `limits.ts`: `talkRequests`, `talkActions` | 429 `rate_limited` |
| Open requests per asker | 1, a rule and not a setting | unique index (T) | `conflict` |
| Requests per asker in 24 h | `TALK_REQUESTS_PER_DAY` 20 | the facts | 429 `day_limit` |
| From A to the same B in 24 h, without a call | `TALK_REQUESTS_PER_PERSON_PER_DAY` 2 | the facts | 429 `person_limit` |
| Open visible requests for one recipient | `TALK_OPEN_FOR_RECIPIENT` 5 | the facts | held |
| Life of a request; length of the call | `TALK_REQUEST_TTL_SECONDS` 60 (max 300); `PRACTICE_CALL_MINUTES` 30 (max 60) | stamped | - |

- Every ending without a call counts alike, held and cancelled ones too. If only a "not now" counted, the 429 would show it.
- The counts cover A's whole **line** (`line_id`), so a new account does not start at zero. **Never B's line:** a 429 on B's new account would reveal who it is.
- One open request for each asker keeps the counts exact. The five can be passed by a few when several ask at once; harmless.

## 6. Contract changes (S6-0, orchestrator)
1. `signaling.ts`: `talk.request.received` `{ request }`, to B; `talk.request.updated` `{ request }`, to both, without the recipient of a held one **and without an account that has just been closed** [R4]. `SERVER_EVENT_TYPES` and the case list of `app:../__tests__/unknownFields.test.ts` grow by two; the "Delivery rules" get two lines.
2. `talk.ts`: `TalkRefusalCode` = `not_available`, `email_not_confirmed`, `practice_off`, `day_limit`, `person_limit`. The last four are about the person who acts.
3. `PracticeRequestFacts` and `PracticeAcceptFacts`: new fact `otherReachable` with the reason `not_reachable`. At the request: **B's profile is visible to A**, by the same SQL fragment as `GET /v1/profiles/:id` (`profiles.ts:17-19, 59`), moved to `db.ts`, so that the 409 and the 404 cannot drift apart. At the accept: A still has a sign-in, or the two are friends.
4. Comments: `:59`, `not_available`, **or the request is stored and never shown to them**; `withinLimits` includes the recipient's open requests at the request, not at the accept; `:28`, "`expiresAt` minus `createdAt` is the length; count it from the arrival, never against the phone's clock; only the server's word ends a request"; at the request `blockedEitherWay` includes "line-blocked", at the accept it does not.
5. New `PracticeOwnState` = `{ state: "ready" | "practice_off" | "email_not_confirmed" }`.
6. `ship/critical_paths.txt`: `projects/yaarian/services/backend/src/talk/**` (the user merges).

**Is S6-0 complete?** None of it is in `939b2efc` yet. The list is complete with two comments more: `practice_off` covers "switched off" and "barred" and has the user's sentence (D-407); `talk.request.received` in `notifications.ts:22` is unused in the first version (D-409). Asking oneself needs no word. What S6e adds (the setting) comes with S6e. [R4]

## 7. Migration 031 (next free number; 030 is the last in `939b2efc`), `talk_requests` only
- `held boolean NOT NULL DEFAULT false`; the guard of 026 already refuses to change it (T). `talk_requests_status_check` again, with `withdrawn_closed`.
- `pending_talk_request_pair` again, with `WHERE status = 'pending' AND NOT held`: with 026's form a held request would answer B's own request with `conflict` and betray itself (T).
- New: unique `(requester) WHERE status = 'pending'`; plain `(recipient) WHERE status = 'pending'`; plain `(requester, created_at)`.
- First statement `LOCK TABLE talk_requests IN ACCESS EXCLUSIVE MODE`; no other table is locked, and the table is empty until the switch is on.

## 8. Creating a request
1. `rate.check`; one snapshot: 401, repeat of the key, own state, B's state. A refused person waits for nobody.
2. `change`: `lockMembership(A, B)` (pair key exclusive, as for a friend request). Look for the key again.
   **In steps 1 and 4 "open" means `pending` and `expires_at` later than now**, for A's request, B's request to A and B's five alike.
3. Tidy up: A's own run-out requests and a run-out one from B to A become `expired`, `ORDER BY id FOR UPDATE SKIP LOCKED`, with their events.
4. **One statement** reads all facts of both people, the counts, the time and A's sign-in. A's own refusals come first. Then **two questions to the same rule**:
   - *What A can see:* `callEligibility("practice", "request")` with every hidden fact set to its good value. Refused: 409 `not_available`.
   - *All facts as they are:* refused now, or one of the server's own facts is not at its good value: **held**. Otherwise shown.
   - **One table names every fact**: `Record<keyof PracticeRequestFacts | keyof ServerFacts, { hidden: boolean; good: boolean }>`. Hidden in the contract: restriction, email, limits (here B's five), busy; all others there are seen. The server's own, all hidden: receiving off, quiet hours, "A blocked B's closed account" (`lineBlockedSql(B, A)`), later the two of S6e. Both questions and test 1b run over it, so there is no second list, and a new fact does not compile until it stands there. On the real rule all 1024 combinations of today's ten facts come out right.
5. `INSERT … ON CONFLICT DO NOTHING`; no row: read by key, then 409 `conflict`. If not held: event to B. This INSERT can still wait, for an accept that holds A's last request; what slips through there is closed by the sweep.

- The key is stored in lower case (026). The same key at the same moment for two people: the unique key lets one through, the other gets `conflict`.
- `connectedSql` (`db.ts:262`) does **not** learn talk requests. T-048 4.2 wants an open one to go on in spite of a line-block, and it does, because the accept does not ask about line-blocks. The app keeps the name it has already read.

## 9. The accept
After a plain check (404, 401, role, state) one transaction. Step 6 is there because suspension, restriction and switch are plain SQL today and can come while step 5 waits.

| # | Step | If not |
|---|---|---|
| 1 | Account keys shared, pair key **shared** | waits for a block, a closing |
| 2 | `SELECT … FROM talk_requests WHERE id FOR UPDATE` | not `pending`: 409 `conflict`, or the repeat of section 5 |
| 3 | **One statement**: facts of `PracticeAcceptFacts`, B's own ones apart, the time, **and that B's sign-in still exists** [R4]. `withinLimits`: at most 20 and at most 2, **this request included**; the recipient's five do not count | sign-in gone: 401; B's own: `practice_off`, `email_not_confirmed`, `conflict`; else `not_available`. The request stays open and runs out |
| 4 | `WITH t AS MATERIALIZED (SELECT clock_timestamp() AS now) UPDATE … SET status = 'accepted', closed_at = t.now … AND expires_at > t.now` | run out: `expired`, event, commit, 409 `conflict` |
| 5 | `INSERT INTO calls (kind 'practice', talk_request_id, caller A, callee B, state 'accepted', created_at = accepted_at = t.now, planned_end_at, accept_session_digest) ON CONFLICT DO NOTHING` | somebody is in another call: **roll back everything**, the request is open again; B's own call `conflict`, else `not_available` |
| 6 | **Read again only the facts about the two people, B's sign-in** [R4], **the switch and other calls** (without the new one). State, time, binding and limits of the request keep the values of steps 3 and 4. It waits for nobody | **roll back everything**, reply as in step 3 |
| 7 | Events after the commit: `talk.request.updated` (`accepted`, `callId`) to both | |

- The sign-in is new since the token route does the same (F-T-041-1201, `rooms/routes.ts`): a B who signed out while the accept waited would get a call that B's phone can never join. [R4]
- One time for steps 4 and 5: with two readings, `closed_at` could fall behind `expires_at`, and 026's check would make a 500 of it. 600 accepts around the last moment: 464 calls, 136 run out, no error (T).
- After the commit, as for a friend call: `prepareRoom` (then `call.accepted` to both, or 503; `reconcileAcceptedCalls` goes on trying). A new call has a new id, so the clean-up of an older room never holds it up. [R4] Then one sweep for these two people, which closes their other open requests; if it fails, the timer does it.
- Steps 4 to 6 live in `calls/practice-start.ts`. S0-12a (`lock-sites.ts:642`) allows exactly this second place, and its scope (`:632`) gets `talk/`.
- **The other cases:** two accepts: the row decides (T). Accept beside cancel or "not now": the row; the loser gets 409 `conflict`. Beside a block: the pair key; the block first: `closed`; the accept first: the block ends the call. Beside a closing: the account key, the same. Another call of either person, or a friend's ring at the same moment: 027; the friend who loses gets `receiving_off` as today.

### Locks, against `939b2efc` [R4]
Order: account keys, pair key, call key, `friend_requests`, **`talk_requests`**, call row, `room_cleanup`.

| Path | Takes | Can wait for |
|---|---|---|
| Create | keys, pair exclusive, tidy (`SKIP LOCKED`), INSERT request | another change of A's own open request |
| Accept | keys, pair shared, one request, **INSERT call, last** | whoever makes or ends another call of A or B |
| Decline, cancel | keys, pair shared, one request | the accept |
| Block (`safety/routes.ts:45-75`) | keys, pair exclusive, friend requests, friendship, consents, requests of the pair, call row `SKIP LOCKED` (**built**) [R4] | the two request sweeps |
| Closing (`auth/replace.ts:92-133`) | key `(0, 0)`, account key exclusive, `sessions`, `accounts`, new account, blocks, restrictions, friend requests by id, **then talk requests by id**, call row `SKIP LOCKED`, last (**built**) [R4] | another closing; the two request sweeps |
| Sweep | requests by id, `SKIP LOCKED` | nobody |
| Hang-up, token, join, both loops, clean-up | as in S5, section 5; **no request row** | as there |

**No circle.** (1) Nobody who holds a call row, or has written a call, asks for a request afterwards: block and closing pass `talk_requests` first, and the paths of the last row never lock it. A change of `calls.state` does not touch the columns of the foreign key to `talk_requests`.
(2) The accept waits at step 5 only for a transaction that has already inserted or ended a call. What such a transaction does afterwards cannot wait for the accept: it writes the clean-up row of its own call, or, for a friend's call that replaces the pair's older one, inserts the new call, and meets nothing, because the waiting accept has no entry in 027's index yet (S3, section 3). [R4: revision 3 said that it does nothing more]
(3) Who waits for a request row or for A's index entry waits for an accept, a decline, a block, a closing or a sweep; each ends by (2) or without waiting. (4) Keys come first everywhere, in ascending order; `(0, 0)` is taken by closings alone, before any other.
- **Closing:** `endCallOf` (`:131`) is the last step and says so in the code. `endTalkRequestsOf` goes **between** `endRequestsOf` (`:130`) and it, never behind it. [R4]
- **The loop that ends calls** now works through all pages in one pass (`9750a987`), each call in a transaction of its own, 250 ms for a held row. So it holds at most one call at a time, and the argument stands. The 30-second loop also ends one call per transaction; who has arrived is remembered for the call, in memory only, and takes no lock. [R4]
- **Pools:** create, accept and closing use the requests' pool, one connection each at a time; an accept can keep one for as long as step 5 waits, as a friend's call does today. The sweep uses the ring sweep's place on the maintenance pool and adds no user to its three connections (`app.ts:54-58`). [R4]

## 10. Running out, block, closing
- **Sweep** (`talk/end.ts`), each second, in the ring sweep's timer (`app.ts:288-292`), **after it and also when it failed**: `expireRingingCalls().catch(log).then(sweep).catch(log)`, each with its own log word, as `closeUnknownAttendance` behind the maintenance pass (D-430). [R4] One statement, at most 100 rows. Time over: `expired`. Else `withdrawn_call`, if A has an accepted call; or B has one and the request is not held; or B has one with `accepted_at > created_at`.
  - A shown request never starts beside a call, so it needs no comparison; that also closes one made while an accept was committing.
  - For a held one the comparison on **B's** side matters: without it a request held because B was in a call would close after a second and so say "in a call" (T). On **A's** side there is none: otherwise A, once in a call, would see a shown request close and a held one stay.
- **Restart:** the first sweep ends what is over; until then reads say `pending`.
- **Block** (`safety/routes.ts:57-61`): the UPDATE gets `RETURNING *` and sends `talk.request.updated`, without the recipient of a held one.
- **Closing:** `endTalkRequestsOf`: `expired` or `withdrawn_closed`, events to the other person only, by the filter that `requestUpdated` has for friend requests. The new account starts without requests; blocks and restrictions are copied already.
- **`USED` (`auth/replace.ts:164`) stays as it is.** Revision 3 and T-048 3.1 wanted talk requests added. But A needs a saved profile to ask, and B is only asked with one; `profile_set` never goes back to false, and it alone makes an account "used". One test holds this. [R4]
- Suspension, restriction and the switch need no hook for requests: the accept refuses from that moment, and nothing lives longer than `TALK_REQUEST_TTL_SECONDS`.

## 11. Before practice calls may be switched on
**S6d proves from beginning to end**, through the real routes and two sockets, a call made by asking and accepting, with both tokens given out: (1) suspension, (2) ban, (3) restriction, (4) switch off, all by SQL; (5) block by either person; (6) closing; (7) time up; (8) hang-up. Each time: ended within 5 s with the right `end_kind`; token and join refused; clean-up recorded; both can start a new call. For 1, 2, 3, 5 and 6 the other person gets the same events and reads as in 8; **only the reply to "End" may be 503 until the room is cleaned up (D-444)** [R4]. The same for an *open* request in 1 to 6: B's accept makes no call. `scripts/e2e-practice-call.ts` does ask, accept, tokens and hang-up against the real LiveKit.
**S6e:** (1) an own setting "practice requests" (`accounts.practice_requests`, on by default; `PUT /v1/me/practice`, and the read shows it). Off: held, friends' calls still ring. (2) `TALK_SHOWN_PER_RECIPIENT_PER_DAY`, 30 as an assumption; beyond it held. Only shown requests count. A can see neither.
**S6f** [R4]: the maintenance pass deletes requests that led to no call, 30 days after their end (question in section 14). Those with a call stay as long as the call's row, because the call refers to them, and nothing deletes calls today.

**The list** [R4], in plain words. "Built" = in `939b2efc` or `9750a987`, not yet on `main`.

| # | What must be in | Where | State |
|---|---|---|---|
| 1 | One person can ask another, who can say yes or not now, and a yes starts the call | S6-0, S6a1 to S6d | designed |
| 2 | Everybody can switch practice requests off without losing calls from friends, and gets only so many a day | S6e | designed |
| 3 | Old requests are deleted: they say who asked whom | S6f | **needs the user's answer** |
| 4 | How long we keep the record of who was in a call, and the calls themselves | D-299; no slice yet | **needs the user's answer** |
| 5 | A call ends within seconds after a block, a closed account, a suspension, a bar or the switch going off, and looks like an ordinary hang-up | S5a to S5c3 | built; last reviews |
| 6 | A call with only one person in it ends after 30 seconds. Its own switch goes on only after a logged try with a real LiveKit and both reviews of the last repair (D-431) | S4d, S5c3 | built, switched off |
| 7 | We have measured on real phones that 30 seconds do not end healthy calls; the user sees the numbers (D-302, D-305) | T-039 | not measured |
| 8 | Two real phones hear each other | T-039 | in work |
| 9 | Both people have confirmed an email address (D-276) | email task | not started |
| 10 | The screens: asking, waiting, the card, the call, the user's sentence for a barred person, "Confirm your email", the right name | no task yet; the name: S5d, S5e | not started |
| 11 | In a call the screen reader cannot reach what lies under the call screen, and says when a block failed (F-T-033-704) | with the screens | open |
| 12 | After a block that worked, the app no longer says "Couldn't block this person" (D-363) | own item | open; I found no slice for it |
| 13 | A phone whose clock is a few seconds wrong can still join (D-293), and the phone's log no longer names the other person's sound track (467) | T-039 backlog | open |
| 14 | One stuck record of a call no longer holds up the others (F-T-041-922) | next server slice | open |
| 15 | The database connections are measured once more with everything running (D-422) | with S6d | open |
| 16 | A new account on the same phone keeps blocks and bars, and signed-out people are hidden from strangers | T-048 | built |
| 17 | Every change to the code of the requests gets both strict reviews (`talk/**` in the critical paths) | S6-0, the user merges | open |
| 18 | `PROJECT.md` says that the first version sends no push | `c8ed18fe`, the user merges | waiting |
| 19 | Somebody reads the reports and can bar or suspend a person quickly, and that person's phone does not lose its key by it (F-T-033-207) | staff tool, T-025; no slice | open; **my addition** |
| 20 | The legal and the age work (D-276) | outside the code | open |
| 21 | The user's separate yes (D-276) | - | last |

Not on this list, because it belongs to the first outside tester and not to this switch: recovery by email, deleting an account, copied sign-in keys (D-352).

## 12. Tests, red first

| # | Test | Mutant that must turn it red |
|---|---|---|
| 1 | **Twin test:** two fresh pairs, everything A gets (replies, events, reads, a second ask, 429) for an unanswered request against each hidden reason; and block and closing against "not now" | `not_available` for one of them; event to B left in; held closed early |
| 1b | **All pairs of reasons**, over the table of section 8: the reply depends on the seen ones only | the mapping by the first reason; one server fact left out |
| 2 | Every 409 `not_available` has the same body and headers; the log names the reason | reason in the reply |
| 3 | B of a held request: list, `GET`, three actions, events, after each ending; also when B asks A | `held` missing in one place; 026's pair index |
| 4 | Own state before B's; A without a profile: 400; B without one: 409, no row; **asking oneself: 400, nothing read or stored** [R4]. `GET /v1/me/practice` in its four cases | order swapped; `profile_set` left out |
| 4b | Without a sweep: A's request, or B's to A, has run out; A asks again: 201, the old one is `expired` | the time left out in step 1 |
| 5 | Repeat of the key: same row, also after the end and after a block; other choice 409; the same key twice at once | repeat after the checks |
| 6 | Limits: 20, 2 and 5; held and cancelled count; over the line; B's new account gives no 429; each limit has its word, `person_limit` the same for a B who is well, blocked or closed | one ending left out; B's line counted |
| 7 | Fact changes while the create or accept waits for the key (block, busy, **sign-out of either** [R4], barred): the later state counts | facts read before the lock |
| 8 | Accept: two at once; beside cancel, "not now", sweep, block, closing; friend ring and second accept for a shared person in every role, **also a friend's call that replaces an older one** [R4] | row lock left out; INSERT without `ON CONFLICT` |
| 9 | Loser of 027: request still `pending`, no call, B's own call `conflict`, A's `not_available` | commit instead of roll back |
| 10 | Accept at the last moment. Held between step 4 and its commit until the time is over: `GET` and list say `pending`, then `accepted` | two readings of the clock; `closed` by the clock |
| 10b | Accept waits at step 5 for a call that is rolled back; meanwhile suspension, restriction, switch off, **B's sign-out** [R4]: no call, the request stays open. The same wait past `expiresAt` with nothing else changed: the call is made | step 6 left out; state or time of the request read again |
| 10c | B accepts A's second request of the day, A's 20th, and one of five open ones | the comparison of the create |
| 11 | Repeated accept: same session (**also after a 503 for the room** [R4]), other session, after the end, by A | session not compared |
| 12 | Sweep: B in a call when asked: the held row stays; a shown one made while an accept commits: closes; B enters a call: held and ordinary close in the same pass; A in a call: the same; a locked row comes again; **the ring sweep fails: requests still end, and the reverse** [R4] | comparison left out for held ones, or used for shown ones or on A's side; one chain without its own `catch` |
| 13 | S5's test 10 with open requests, 20 rounds, with the real closing; detector checked | requests ended behind the call in the closing (seen by the scan or by a forced order) [R4] |
| 14 | No push and no VoIP for any step; **nobody with a talk request has `profile_set` false** [R4] | `delivery.standard` added |
| 15 | Section 11 | each condition of `MUST_END` removed |

- **Tests with a closing** (1, 7, 8, 13, 15): the key `(0, 0)` is one for the whole test database, so a registration may get 503 after 5 s because of another suite. The test asks again after a 503, as `6775f04e` does; a 503 alone is no failure and no success. [R4]
- For the screens slice: a yes after `expiresAt`, on the screen and after leaving it; no network; restart after joining and a second phone: neither ends the call; phone clock five minutes wrong: the same countdown; "End" with 503. [R4]
- **Existing tests that change on purpose:** `email-confirmed-at.test.ts:19` (its list gets `talk/facts.ts`), `lock-sites.one-live-call.test.ts` (second place), `contracts.test.ts:745` and `unknownFields.test.ts:249` (two events), `talk.test.ts` (new fact), `talk-schema.test.ts:406` (index, status list). The builder searches for more and names them.

## 13. Old server, old app, slices
- One server instance. Before a rollback past S6: switch off, wait for the configured life of a request (up to 300 s), then end running practice calls. The older server reads talk requests only for a practice call. It has no sweep: what is still `pending` stays so until the new server is back; harmless.
- An old app ignores the two events and shows no card; the request runs out. No forced update.

**Base [R4]:** `6775f04e` (it contains `939b2efc`) with `9750a987` taken in; nothing else is missing. Until it is on `main`, the slices are stacked on it. All that S6 waited for (T-048 S3b, S4, S6; S5a to S5c3; D-407, D-409) is built or answered.

| Slice | Content | Lines, estimated | Waits for |
|---|---|---|---|
| S6-0 | Section 6 | 140 | - |
| S6a1 | 031, facts, decision in two steps, create, own refusals, the three counts, the limits for each minute; tests 1 (replies and events), 1b, 2, 4, 4b, 5, 7 (create) | 350 | S6-0 |
| S6a2 | Both reads, own state, the wide tests of the limits; tests 3 (reads), 4 (own state), 6 | 260 | S6a1 |
| S6b | "Not now", cancel, sweep, block and closing (**without `USED`**) [R4]; tests 1 and 3 (all endings), 12, 14 | 360 | S6a1; may be built beside S6a2 [R4] |
| S6c | Accept, `practice-start.ts`, lock scan; tests 7 (accept), 8 to 11, 13 | 430 | S6b |
| S6d | The proof of section 11, README; the endings by SQL and by closing are already tested on calls put in by hand, so only the way through the routes is new [R4] | 250 | S6c |
| S6e | Setting and daily number, with contract and migration | 250 | S6c |
| S6f [R4] | Deleting old requests | 100 | S6b, the user's answer |

Each is safe alone, because the switch is off. All critical: Opus and Astra each. In every slice (D-405): search `projects/yaarian/scripts` for the words and events that change, and run `npm run test:e2e` once before the push.

**Not verified.** No server code of S6 exists. (T) was SQL on migrations 001 to 028, with my own simplified block and closing: `ship/reports/review-artifacts/T-041/s6-design-trial/`. The checker's mix (`s6-design-opus-r1/`) had friend calls, the loops, clean-up and the closing order of that time: 120 rounds, no deadlock. **For revision 4 I only read and ran nothing** [R4]: the lock table is checked by eye against `939b2efc`, and test 13 is the first real proof with today's closing. No time was measured. The numbers in section 5 are guesses. In the list of section 11 the states come from the decision log and the code; I did not ask GitHub.

## 14. Question to the user [R4]
**How long do we keep old practice requests that led to no call?** They say who asked whom, and when. Asked before the switch goes on; only S6f waits for it.
- **(a) Recommended:** 30 days, as for reports. Long enough to look into a complaint about pestering.
- **(b)** 24 hours, the shortest time the daily limits need. Less is stored, but a complaint can no longer be checked.
- How long we keep calls and the record of who was in them is a question of its own (number 4 of the list) and better asked together with the legal work.
