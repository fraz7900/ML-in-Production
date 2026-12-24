# T-041 S6: asking somebody for a practice call, and the call that starts from it (server)

Design only, **revision 5**, 2026-12-24, after the fresh Astra's FAIL of revision 4 (F-T-041-1281 to 1289; D-464). **[R5] marks what changed against revision 4**; its own marks are gone, their rules stand. **[R5b] marks what its fresh check brought in** (PASS, F-T-041-1781 to 1791; read in the code, not tried again). **Commit read: `f96cd1d4`.** Server paths are under `projects/yaarian/services/backend/src`, `app:` is `apps/mobile/src`, `shared:` is `packages/shared/src`. A = the person who asks, B = the person asked. **(T)** = tried in SQL for an earlier revision, **(T5)** = tried for this one, beside the real functions of `f96cd1d4` (section 13); the rest is read, not run.

| Finding [R5] | Place | Change |
|---|---|---|
| 1281, 1282, 1283 | 8, 9 Locks, 12 | A create takes a new **talk key** of each person, then **waits for the rows it could collide with**, then reads all facts. Nothing waits after the facts. All limits are exact |
| 1284 | 5, 6, 10, 11 | A key is good as long as the request is kept, at least 24 h; the app throws its key away after 60 s |
| 1285 | 3 | First read after 5 s, then every 10 s; 503 for a token is repeated as today |
| 1286 | 6, 13 | The five words get their way through the server's error type, **its log (a third place)** and the app's decoder |
| 1287 | 5, 12 | Asking oneself: 401 first, then 400, before anything about people is read |
| 1288 | 9 | One time decides about the end of a request, in one step, with one answer |
| 1289 | 3, 14 | The waiting text promises nothing; two proposals |

## 1. Recommendation
1. **Two kinds of "no" for A, not nine.** If A cannot see B's profile, or the language is not in it: 409 `not_available` at once, **whatever else is true of B**. A learns nothing that the profile does not say. If A *can* see B, but B cannot or does not want to be asked now, the request is **stored but never shown to B** (`held`, as in T-048 S4) and runs out, and A sees what A sees when B just does not answer (the cases: section 3).
2. **One open request for each asker**, held by a unique index, so nobody can ask ten people at once.
3. **A create decides after its last wait** (section 8). [R5]
4. **The accept is one transaction**: take the request, then insert the call as `accepted`; the INSERT is the last statement that can wait. 027 decides if either person is in another call.
5. **No push in the first version, 60 seconds** (D-409 a). Requests reach only an open app.
6. **Contract:** two events, five words, one fact, one read of the own state. No word tells A more about B than `closed`.
7. Fourteen small slices after the contract; three of them (S6e1, S6e2, S6f) are needed only before the switch [R5b]. `talk/**` becomes a critical path.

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
| **`withdrawn_closed` (new)** | A's or B's account is closed (T-048); its own word, so that staff do not read a closing as a block | `closed` | `closed` |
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

- **One text for every ending**, and the same next step: "No practice call this time. {name} may be busy." Never "declined", "offline" or "in a call".
- **While waiting, one text too, shown or held, without a promise** [R5]: the user chooses between two (section 14).
- **The app's clock never ends a request.** The length is `expiresAt` minus `createdAt`, counted from the first time this app sees the request (reply, event or list), never against the phone's clock; a later read does not start it anew. It is an upper limit: an app opened in second 50 counts too long, which does no harm [R5b]. When it is over, the waiting text stays until the server says something else than `pending`. B's card stays as long; a late tap gets `conflict`.
- **503 on asking** [R5b]: the app keeps its key and sends the same request once more by itself after 2 s. Until a 201 or 200 comes, the button only shows that it is working; the waiting text does not stand there yet. After a second 503 it says one sentence (question 3, section 14) and offers "Try again".
  - "Try again" does the same once more: same key, one repeat. When the key is 60 s old, the app reads the list first and takes a new key only if no request of its own is open. That is two of the ten creates a minute for each tap.
  - If A leaves instead, the app reads the list once and cancels what it finds: a 503 at the COMMIT can, rarely, hide a request that was stored.
  - The sentence never names B: the wait may come from anybody who asks A or B, or from the server.
- **When A's app reads the request** [R5], besides the events and every reconnect: about 5 s after sending, then every 10 s (15 to 55), then 2 s after the end and every 2 s until the server's word is another; after ten such reads every 10 s. So a yes whose two events were lost is found after 10 s at most, before the 30-second loop (D-302) ends the call. `GET` has no limit for each minute, as `GET /v1/calls/:id` has none today; about 7 reads for a request need none.
- **The token right after `accepted`** may meet 503, because `talk.request.updated` goes out before the room is ready. The app repeats as today (`tokenProvider.ts`: 4 tries, 1, 2 and 4 s between, 10 s in all): 4 of the 20 tokens a minute. [R5]
- **A call that has ended is never shown as live:** `accepted` with a `callId` only says that there was a call. The app joins only by a token; 403 = it has ended: "No practice call this time." [R5]
- **A late yes:** if A is still on the waiting screen, `accepted` counts and A joins. The app remembers its own request and whether it has joined the call. It ends the call at once only if this app sent the request, left or cancelled it, and **never joined**. An app that starts anew during a call it had joined goes on as today; another phone of A's never ends the call by itself.
- **That "End" can answer 503** until the room is cleaned up, about a second (D-444). The call is over all the same; the app shows nothing of it and does not wait. A may ask somebody else at once, because "in a call" goes by the state of the call, not by its room.
- **No network:** "No connection. Trying again.", never that there was no call. If A leaves the screen, the app sends the cancel as soon as it can; until then a yes can still make a call, which A does not join and the 30-second loop ends.
- **What still shows:** an end before `expiresAt` was not simply missed (accepted, `shared:talk.ts:55-59`). It fits "not now", a block and another call alike.
- **Why not 409 for a busy B:** someone who asks each minute could read off when B is on the phone and when B sleeps. **The price:** A waits up to a minute for somebody who was never asked, and can cancel at any time. B learns the own reason from `GET /v1/me/practice` ("Confirm your email to be asked").
- **Time:** one statement always reads all facts, so no reason is quicker than another. Shown and held differ by a delivery after the commit. **Accepted** [R5]: while somebody else is just asking B, or B is just asking, A's create waits for B's talk key, normally some ms; it looks like any slow reply.
- **Two people ask each other at the same moment:** the second gets 409 `conflict`, reads the list, finds the other's request and can accept it with one tap. The server never makes a call of two requests: nobody would have said yes.
- **If A's request is held and B now asks A,** A's must not get in B's way: the pair index counts visible requests only (T). A can then guess that B had not seen A's. Accepted: only B's own act brings it about, and never for a block, because a line-blocked person cannot ask.

**What B sees:** the card with A's id, language and prompt; the name comes from A's profile, read when the card appears. B never learns that a request was held, that A was barred, or how often A asked.

## 4. No push, quiet hours, 60 seconds
- **No push** (D-409 a; the sentence in `PROJECT.md` waits as `c8ed18fe` for the user's merge). B can only answer with the app open, so with few users most requests to strangers will run out. The server must not help by saying who is online; that is open-to-talk (D-250, D-251).
- **60 seconds are right without a push; with one I would take 180.** A later push goes to B under the same condition as the event, through `pushPool`, and asks again when it goes out, as "missed call" does (`calls/routes.ts`, `expired`): account not closed, request open and not held.
- **Quiet hours and "receiving off" hold a stranger's request**, also while B uses the app. VoIP: never (026, `calls_talk_stage_check`).

## 5. Routes
New folder `talk/`: `routes.ts`, `facts.ts`, `end.ts` (block, closing, sweep). Every reply `cache-control: private, no-store`. All: 400 `invalid_request`, 401 `unauthorized` (no sign-in, or not active), 429, 503 as today.

| Route | Reply | Refusals, in this order |
|---|---|---|
| `POST /v1/talk-requests` `TalkRequestCreate` | 201 `TalkRequest`; **repeat with the same key and choice: 200, the request as it is now** | 401; **400 for asking oneself: right after the sign-in, before any read about the two people, any lock and any write (D-430)** [R5]; 409 `conflict` same key, other choice. A's own state: 409 `practice_off` (switched off, or A barred); 409 `email_not_confirmed`; 400 no saved profile, or the language is not in it; 409 `conflict` (A in a call, A has an open request, or B's visible request to A is open); 429 `day_limit`, then 429 `person_limit`. Then B: 409 `not_available`. 503 after 2 s of waiting (section 8) [R5] |
| `GET /v1/talk-requests` | `{ items }`: open ones that I may see, and an accepted one whose call still runs | - . No list of past requests: nobody can look up who said no |
| `GET /v1/talk-requests/:id` | `TalkRequest` in any state | 404 for a stranger, an unknown id, and the recipient of a held one |
| `GET /v1/me/practice` | `{ state }`: `ready`, or the first of `practice_off`, `email_not_confirmed` | Nothing about others or held requests. One function decides it here, at the create and at the accept. Without a saved profile it says `ready` too; the create then answers 400 [R5b] |
| `POST …/:id/actions` `accept` | 200 `TalkCallView` | 404 as above, or not the recipient; 409 `conflict` (closed, run out, B in a call, other session); 409 `practice_off`, `email_not_confirmed` (B's own); 409 `not_available` (A or the pair, one word for all); 503 room not ready |
| `decline` (B), `cancel` (A) | 200 `TalkRequest`; the same person's repeat gives 200 again | 404; 409 `conflict` if it ended in another way, or its time is over: then the action stores `expired` |

- **How long a key is good** [R5]: as long as the request is kept, at least 24 hours after it was made. After that the same key makes a new request. So **the app throws its key away 60 s after it first sent it**, also without a reply: then it never repeats the POST, but reads the list, finds its one open request, if any, and shows or cancels it. The server keeps no table of old keys; `TALK_REQUEST_RETENTION_HOURS` under 24 does not start.
- **`practice_off` is one word for "switched off" and "barred"**; the app's sentence for it is the user's: "Practice calls are not available to you right now." (D-407 a)
- After `conflict` the app reads the list or the request and shows what is there. The refusal reason goes into `logCode` only, never with ids.
- **Repeated accept:** no lock on the request. `lockCall(id, me, live)`, `isAcceptingSession`, `roomDecision("token")`; the same call while it runs, and `prepareRoom` again if its room is not ready, so that a 503 can be repeated; afterwards or from another session 409 `conflict`.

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
- **All counts are exact** [R5]: every create that could change a count holds the talk key of the person it counts for (T5). The one open request is not enough for it: a request can be made and cancelled between another's count and insert.

## 6. Contract changes (S6-0, orchestrator)
The words are in `changes-for-orchestrator.md` [R5].
1. `signaling.ts`: `talk.request.received` `{ request }`, to B; `talk.request.updated` `{ request }`, to both, without the recipient of a held one and without an account that has just been closed.
2. `talk.ts`: `TalkRefusalCode` = `not_available`, `email_not_confirmed`, `practice_off`, `day_limit`, `person_limit`. The last four are about the person who acts. **It is a type of the contract, so that server and app take it from one place** (their changes: section 13) [R5].
3. `PracticeRequestFacts` and `PracticeAcceptFacts`: new fact `otherReachable` with the reason `not_reachable`. At the request: **B's profile is visible to A**, by the same SQL fragment as `GET /v1/profiles/:id` (`profiles.ts:17-19, 59`), moved to `db.ts`, so that the 409 and the 404 cannot drift apart. At the accept: A still has a sign-in, or the two are friends.
4. Comments: on `not_available`, on `withinLimits`, on `blockedEitherWay`, on the length of a request, and **on the key: how long it is good** [R5].
5. New `PracticeOwnState` = `{ state: "ready" | "practice_off" | "email_not_confirmed" }`.
6. `talk.request.received` in `notifications.ts:22` is unused in the first version (D-409).
7. `ship/critical_paths.txt`: `projects/yaarian/services/backend/src/talk/**` (the user merges).

What S6e1 adds (the setting) comes with S6e1.

## 7. Migration 031 (next free number; 030 is the last in `f96cd1d4`), `talk_requests` only
- `held boolean NOT NULL DEFAULT false`; the guard of 026 already refuses to change it (T). `talk_requests_status_check` again, with `withdrawn_closed`.
- `pending_talk_request_pair` again, with `WHERE status = 'pending' AND NOT held`: with 026's form a held request would answer B's own request with `conflict` and betray itself (T).
- New: unique `(requester) WHERE status = 'pending'`; plain `(recipient) WHERE status = 'pending'`; plain `(requester, created_at)`; **plain `(recipient, created_at)` comes with S6e2** [R5].
- First statement `LOCK TABLE talk_requests IN ACCESS EXCLUSIVE MODE`; no other table is locked, and the table is empty until the switch is on.

## 8. Creating a request [R5]
1. In this order [R5b]: sign-in (401); 400 for oneself; `rate.check`; then one snapshot: repeat of the key, own state, B's state. A refused person takes no place, waits for nobody and holds up nobody.
   **Then a place, 3 for each server** [R5b]: `creates.run("create", requestSignal(), deadline, () => change(pool, …, remainingMs(deadline)))`, with `creates = new Admission(3)` (`admission.ts`), as a registration does that replaces an account (`auth/replace.ts:28, 51`). Who gets no place waits for one **without a connection**. So creates hold at most 3 of the 10 connections of the shared pool, whatever they wait for.
2. `change`: `lockPairKeys(A, B, "shared")`, then **`lockTalkKeys(A, B)`**: the talk key of each, exclusive, in ascending order. The pair key can be shared now: the talk keys part two creates, and a block still takes it exclusive.
3. **Wait for every row that the INSERT could meet:** `SELECT id … WHERE status = 'pending' AND (requester = A OR (requester = B AND recipient = A AND NOT held)) ORDER BY id FOR UPDATE`. At most two rows. **Without `SKIP LOCKED`:** whoever holds one (sweep, accept, "not now", cancel, block, closing) is waited for *here*.
   **One time limit of 2 s for all of it** [R5b]: the wait for a place, the connection, all keys, the rows and the rest up to the COMMIT. The third argument of `change` does this (`transactWithin`, `budget.ts`): before each statement `lock_timeout` *and* `statement_timeout` get what is left; `lock_timeout` alone starts anew for each lock and each holder (F-T-030-1141). Beyond it 503, and the app may ask again with the same key. Nothing is stored then, unless the limit ends in the COMMIT itself; the same key finds that request.
4. **One statement** reads its time `t` and all facts of both people, the counts, A's sign-in and the key. "Open" means `pending` and `expires_at > t`, everywhere alike. The key first (repeat, or `conflict`), then A's own refusals, then **two questions to the same rule**:
   - *What A can see:* `callEligibility("practice", "request")` with every hidden fact set to its good value. Refused: 409 `not_available`.
   - *All facts as they are:* refused now, or one of the server's own facts is not at its good value: **held**. Otherwise shown.
   - **One table names every fact**: `Record<keyof PracticeRequestFacts | keyof ServerFacts, { hidden: boolean; good: boolean }>`. Hidden in the contract: restriction, email, limits (here B's five), busy; all others there are seen. The server's own, all hidden: receiving off, quiet hours, "A blocked B's closed account" (`lineBlockedSql(B, A)`), later the two of S6e. Both questions and test 1b run over it, so there is no second list, and a new fact does not compile until it stands there. On the real rule all 1024 combinations of today's ten facts come out right (T).
5. The rows of step 3 with `expires_at <= t` become `expired`, with their events. They are already locked, so this waits for nobody.
6. `INSERT … created_at = t … ON CONFLICT DO NOTHING`, `COMMIT`; if not held, the event to B. It waits for nobody: a row that could collide belongs to A, whose talk key we hold, or was locked in step 3. No row inserted is therefore a fault, not a `conflict`: 503 with the log word `talk_insert_met_row` [R5b]; a limit that ran out stands in the log as `internal`, so the two can be told apart.

- **A refusal rolls back**, and the rows of step 3 stay for the sweep.
- **Why step 3, when the keys already stand first?** The sweep, an accept, a "not now", a cancel, a block and a closing take no talk key and can hold A's old row. With the keys alone the INSERT waited for them *after* the facts, and finding 1282 stood (T5). To give all of them the talk key would be more code and more waiting.
- **What the key is:** `T(x) = (lock_seq, 0)`, in one new helper of `db.ts`. The second number 0 is free: the account key is `(0, x)`, the pair key `(lo, hi)`, the call key `(lo, -hi)`, the notice key `(-lo, hi)`, and `lock_seq` begins at 1.
- **An account is enough; it need not be the line.** A line has one living account. Its closing takes the account key exclusive, and a create holds it shared; so all creates of the old account have ended before the new one exists, and the count over the line sees them.
- **Not the account key, exclusive:** every message, socket event, hang-up and token of both people takes it shared, and A could read from its own wait that B is active. **Not one key for all creates:** one create behind a slow accept would stop everybody's.
- **How long can a create hold others up?** Whoever else asks A or B waits, normally some ms, 2 s at most (sweep of 100 rows: 9 to 20 ms in the middle, 93 ms at the longest) (T5). **Who asked at about the same moment can get 503 with it**, because their 2 s end at the same time; who asks later gets through [R5b]. I know of no holder that keeps a request row for seconds: an accept whose person is in another call answered after 1 ms in the check. The 2 s are for what nobody foresaw. **The price of the 3 places** [R5b]: three stuck creates hold up all other creates for up to 2 s, but nothing else of the server. A create that waits for a place holds no lock and no connection, so it adds no circle.
- The time `t` goes from statement to statement as text or stays in SQL: a JavaScript `Date` drops the microseconds, and the checks of 026 compare them.
- The key is stored in lower case (026). The same key twice at once: 201 and 200 with the same id (T5).
- `connectedSql` (`db.ts`) does **not** learn talk requests. T-048 4.2 wants an open one to go on in spite of a line-block, and it does, because the accept does not ask about line-blocks. The app keeps the name it has already read.

## 9. The accept
After a plain check (404, 401, role, state) one transaction. Step 6 is there because suspension, restriction and switch are plain SQL today and can come while step 5 waits.

| # | Step | If not |
|---|---|---|
| 1 | Account keys shared, pair key **shared**. No talk key [R5] | waits for a block, a closing |
| 2 | `SELECT … FROM talk_requests WHERE id FOR UPDATE` | not `pending`: 409 `conflict`, or the repeat of section 5 |
| 3 | **One statement, begun after the row is locked, reads its time `t`** and the facts of `PracticeAcceptFacts`, B's own ones apart, and that B's sign-in still exists. Judged in this order: B's sign-in; **the end of the request**; B's own state; the rest [R5]. `withinLimits`: at most 20 and at most 2, **this request included**; the recipient's five do not count | sign-in gone: 401. **`expires_at <= t` (`request_expired`): store `expired`, one event to each, COMMIT, 409 `conflict`, whatever else is true** [R5]. B's own: `practice_off`, `email_not_confirmed`, `conflict`; else `not_available`: the request stays open and runs out |
| 4 | `UPDATE … SET status = 'accepted', closed_at = GREATEST(t, created_at)`. **It asks for no time again** [R5] | - |
| 5 | `INSERT INTO calls (kind 'practice', talk_request_id, caller A, callee B, state 'accepted', created_at = accepted_at = t, planned_end_at, accept_session_digest) ON CONFLICT DO NOTHING` | somebody is in another call: **roll back everything**, the request is open again; B's own call `conflict`, else `not_available` |
| 6 | **Read again only the facts about the two people, B's sign-in, the switch and other calls** (without the new one). State, time, binding and limits of the request keep the values of step 3. It waits for nobody | **roll back everything**, reply as in step 3 |
| 7 | Events after the commit: `talk.request.updated` (`accepted`, `callId`) to both | |

- The sign-in is read since the token route does the same (F-T-041-1201, `rooms/routes.ts`): a B who signed out while the accept waited would get a call that B's phone can never join.
- **One time for state, facts, request and call** [R5] (T5: 600 accepts around the last moment, 355 calls, 245 run out, no error; run out *and* switched off during the wait: `conflict`, stored `expired`).
- **Decline and cancel** do steps 1 to 3 in the same way: row, then one time and the sign-in, then the end. [R5]
- After the commit, as for a friend call: `prepareRoom` (then `call.accepted` to both, or 503; `reconcileAcceptedCalls` goes on trying). A new call has a new id, so the clean-up of an older room never holds it up. Then one sweep for these two people, which closes their other open requests; if it fails, the timer does it.
- Steps 4 to 6 live in `calls/practice-start.ts`. S0-12a (`lock-sites.ts`) allows exactly this second place, and its scope gets `talk/`.
- **The other cases:** two accepts: the row decides (T). Accept beside cancel or "not now": the row; the loser gets 409 `conflict`. Beside a block: the pair key; the block first: `closed`; the accept first: the block ends the call. Beside a closing: the account key, the same. Beside a create of either person: at most the row of A's old request [R5]. Another call of either person, or a friend's ring at the same moment: 027; the friend who loses gets `receiving_off` as today.

### Locks, against `f96cd1d4` [R5]
Order: account keys, pair key, **talk keys**, `friend_requests`, `talk_requests`, call row, `room_cleanup`. The call key stands where the talk keys stand; no path takes both.

| Path | Takes | Can wait for |
|---|---|---|
| **Create** [R5] | keys, pair **shared**, two **talk keys** ascending, at most two requests by id, INSERT request | a place, a block, a closing, another create, whoever holds one of the two rows: 2 s at most for all together [R5b] |
| Accept | keys, pair shared, one request, **INSERT call, last** | block, closing; a create, sweep, cancel on the row; whoever makes or ends another call of A or B |
| Decline, cancel | keys, pair shared, one request | the same, without the last |
| Block (`safety/routes.ts:39-80`) | keys, pair exclusive, friend requests, friendship, consents, requests of the pair **by id (today without an order)** [R5], call row `SKIP LOCKED` | all pair acts; the two request sweeps; a create of A or B with somebody else |
| Closing (`auth/replace.ts`) | key `(0, 0)`, account key exclusive, `sessions`, `accounts`, new account, blocks, restrictions, friend requests by id, **then talk requests by id**, call row `SKIP LOCKED`, last | another closing; all acts of the account; both request sweeps; a create of the *other* person of one of its requests |
| Sweep | requests by id, `SKIP LOCKED` | nobody |
| Sign-out | one `sessions` row | a socket send |
| Hang-up, token, join, both loops, clean-up | as in S5, section 5; **no request row, no talk key** | as there |

**No circle.** (1) Only creates hold talk keys. A create takes them in ascending order after all its other keys, so nobody who holds a talk key waits for a key of another kind.
(2) **Two creates never meet on a row.** A create locks rows whose asker is A or B, and holds the talk keys of both. So behind its talk keys it waits only for an accept, a "not now", a cancel, a block, a closing or a sweep, and none of these ever asks for a talk key, nor for an account or pair key once it holds a request row.
(3) Nobody who holds a call row, or has written a call, asks for a request afterwards: block and closing pass `talk_requests` first, and the paths of the last row never lock it. A change of `calls.state` does not touch the columns of the foreign key to `talk_requests`.
(4) The accept waits at step 5 only for a transaction that has already inserted or ended a call. What such a transaction does afterwards cannot wait for the accept: it writes the clean-up row of its own call, or, for a friend's call that replaces the pair's older one, inserts the new call, and meets nothing, because the waiting accept has no entry in 027's index yet (S3, section 3).
(5) Several request rows are always taken by id; who holds one row only (accept, decline, cancel) waits for no second one. `(0, 0)` is taken by closings alone, before any other.
(6) The foreign keys of the INSERT to `accounts` want `KEY SHARE`; only a closing changes an account in a way that forbids it, and it is excluded by the account keys.
- **The scan:** `lockTalkKeys` joins the helpers of rule "T-048 exclusive two-int key" (`lock-sites.ts:605`); on the patched copy this is the only thing it reports (T5). A new rule: `lockTalkKeys` is called in `talk/` only, once, after `lockPairKeys`.
- **Closing:** `endCallOf` (`auth/replace.ts:131`) is the last step and says so in the code. `endTalkRequestsOf` goes **between** `endRequestsOf` (`:130`) and it, never behind it.
- **The loop that ends calls** works through all pages in one pass, each call in a transaction of its own, 250 ms for a held row. The 30-second loop also ends one call per transaction; who has arrived is remembered in memory only, and takes no lock.
- **Pools:** create, accept and closing use the requests' pool, one connection each at a time, all creates together 3 [R5b]; an accept can keep one for as long as step 5 waits, as a friend's call does today. The sweep uses the ring sweep's place on the maintenance pool and adds no user to its three connections (`app.ts:54-59`).

## 10. Running out, block, closing
- **Sweep** (`talk/end.ts`), each second, in the ring sweep's timer (`app.ts:289-293`), **after it and also when it failed**: `expireRingingCalls().catch(log).then(sweep).catch(log)`, each with its own log word (D-430): `ring_sweep_failed` and `talk_sweep_failed` [R5b], through `warnNotice` (one line a minute). `logger.error("ring_sweep")`, as today, prints only `internal`. **One statement, a transaction of its own, at most 100 rows, `SKIP LOCKED`:** it waits for no create, and a create waits for it only as long as the statement takes [R5]. Time over: `expired`. Else `withdrawn_call`, if A has an accepted call; or B has one and the request is not held; or B has one with `accepted_at > created_at`.
  - A shown request never starts beside a call, so it needs no comparison; that also closes one made while an accept was committing.
  - For a held one the comparison on **B's** side matters: without it a request held because B was in a call would close after a second and so say "in a call" (T). On **A's** side there is none: otherwise A, once in a call, would see a shown request close and a held one stay.
- **Restart:** the first sweep ends what is over; until then reads say `pending`.
- **Block** (`safety/routes.ts:57-61`): the UPDATE first takes its rows `ORDER BY id FOR UPDATE` [R5], gets `RETURNING *` and sends `talk.request.updated`, without the recipient of a held one.
- **Closing:** `endTalkRequestsOf`: `expired` or `withdrawn_closed`, events to the other person only, by the filter that `requestUpdated` has for friend requests. The new account starts without requests; blocks and restrictions are copied already.
- **`USED` (`auth/replace.ts:164`) stays as it is:** A needs a saved profile to ask, and B is only asked with one; `profile_set` never goes back to false, and it alone makes an account "used". One test holds this.
- Suspension, restriction and the switch need no hook for requests: the accept refuses from that moment, and nothing lives longer than `TALK_REQUEST_TTL_SECONDS`.
- **Deleting (S6f)** touches ended requests only, so it meets nobody of section 9; never sooner than 24 h after the end: the key (section 5) and both daily numbers need them so long. [R5]

## 11. Before practice calls may be switched on
**S6d1 proves from beginning to end**, through the real routes and two sockets, a call made by asking and accepting, with both tokens given out: (1) suspension, (2) ban, (3) restriction, (4) switch off, all by SQL; (5) block by either person; (6) closing; (7) time up; (8) hang-up. Each time: ended within 5 s with the right `end_kind`; token and join refused; clean-up recorded; both can start a new call. For 1, 2, 3, 5 and 6 the other person gets the same events and reads as in 8; only the reply to "End" may be 503 until the room is cleaned up (D-444). The same for an *open* request in 1 to 6: B's accept makes no call. `scripts/e2e-practice-call.ts` does ask, accept, tokens and hang-up against the real LiveKit.
**S6e1 and S6e2:** (1) an own setting "practice requests" (`accounts.practice_requests`, on by default; `PUT /v1/me/practice`, and the read shows it). Off: held, friends' calls still ring. (2) `TALK_SHOWN_PER_RECIPIENT_PER_DAY`, 30 as an assumption; beyond it held. Only shown requests count, and the number is exact, because it is read under B's talk key [R5]. A can see neither.
**S6f:** the maintenance pass deletes requests that led to no call, 30 days after their end (question in section 14), **24 h at least** [R5]. Those with a call stay as long as the call's row, because the call refers to them, and nothing deletes calls today.

**The list**, in plain words. "Built" = in `f96cd1d4`, not yet on `main`. States as in revision 4, with D-449; I have not asked GitHub.

| # | What must be in | Where | State |
|---|---|---|---|
| 1 | One person can ask another, who can say yes or not now, and a yes starts the call. **Two requests at the same moment never block each other for good and never pass a limit** [R5] | S6-0, S6a0 to S6d | designed |
| 2 | Everybody can switch practice requests off without losing calls from friends, and gets only so many a day | S6e | designed |
| 3 | Old requests are deleted: they say who asked whom. **Not before 24 hours** [R5] | S6f | **needs the user's answer** (question 6, D-449) |
| 4 | How long we keep the record of who was in a call, and the calls themselves | D-299; no slice yet | asked with the legal work (D-449) |
| 5 | A call ends within seconds after a block, a closed account, a suspension, a bar or the switch going off, and looks like an ordinary hang-up | S5a to S5c3 | built; last reviews |
| 6 | A call with only one person in it ends after 30 seconds. Its own switch goes on only after a logged try with a real LiveKit and both reviews of the last repair (D-431) | S4d, S5c3 | built, switched off |
| 7 | We have measured on real phones that 30 seconds do not end healthy calls; the user sees the numbers (D-302, D-305) | T-039 | not measured |
| 8 | Two real phones hear each other | T-039 | in work |
| 9 | Both people have confirmed an email address (D-276) | email task | not started |
| 10 | The screens: asking, waiting **(the user's sentence, section 14; first look after 5 seconds; no repeat after 60)** [R5], the card, the call, the user's sentence for a barred person, "Confirm your email", the right name; **the app knows the five new words of the server** [R5] | no task yet; the name: S5d, S5e | not started |
| 11 | In a call the screen reader cannot reach what lies under the call screen, and says when a block failed (F-T-033-704) | with the screens | open |
| 12 | After a block that worked, the app no longer says "Couldn't block this person" (D-363) | S5e (D-449) [R5] | open |
| 13 | A phone whose clock is a few seconds wrong can still join (D-293), and the phone's log no longer names the other person's sound track (467) | T-039 backlog | open |
| 14 | One stuck record of a call no longer holds up the others (F-T-041-922) | next server slice | open |
| 15 | The database connections are measured once more with everything running (D-422), **with several people asking the same person at once** [R5] | S6d2; creates that wait already in S6a1c [R5b] | open |
| 16 | A new account on the same phone keeps blocks and bars, and signed-out people are hidden from strangers | T-048 | built |
| 17 | Every change to the code of the requests gets both strict reviews (`talk/**` in the critical paths) | S6-0, the user merges | open |
| 18 | `PROJECT.md` says that the first version sends no push | `c8ed18fe`, the user merges | waiting |
| 19 | Somebody reads the reports and can bar or suspend a person quickly, and that person's phone does not lose its key by it (F-T-033-207) | T-025; at least a written, tried procedure with a named person (D-449) [R5] | open |
| 20 | The legal and the age work (D-276) | outside the code | open |
| 21 | The user's separate yes (D-276) | - | last |

Not on this list, because it belongs to the first outside tester and not to this switch: recovery by email, deleting an account, copied sign-in keys (D-352).

## 12. Tests, red first

| # | Test | Mutant that must turn it red |
|---|---|---|
| 1 | **Twin test:** two fresh pairs, everything A gets (replies, events, reads, a second ask, 429) for an unanswered request against each hidden reason; and block and closing against "not now" | `not_available` for one of them; event to B left in; held closed early |
| 1b | **All pairs of reasons**, over the table of section 8: the reply depends on the seen ones only | the mapping by the first reason; one server fact left out |
| 2 | Every 409 `not_available` has the same body and headers; the log names the reason. **Each of the five words arrives as body and log word through the real error handler** [R5] | reason in the reply; a word missing in `logging.ts` |
| 3 | B of a held request: list, `GET`, three actions, events, after each ending; also when B asks A | `held` missing in one place; 026's pair index |
| 4 | Own state before B's; A without a profile: 400; B without one: 409, no row; **asking oneself: 401 without a sign-in, else 400, and after the look-up of the sign-in no query, no lock, no event** [R5]. `GET /v1/me/practice` in its four cases, and `ready` without a saved profile [R5b] | order swapped; `profile_set` left out |
| 4b | Without a sweep: A's request, or B's to A, has run out; A asks again: 201, the old one is `expired`; **also when a sweep that held it rolls back** [R5] | the time left out in step 4 |
| 5 | Repeat of the key: same row, also after the end and after a block; other choice 409; the same key twice at once: 201 and 200. **A server set to keep requests for 23 h does not start** [R5] | repeat after the checks |
| 6 | Limits: 20, 2 and 5; held and cancelled count; over the line; B's new account gives no 429; each limit has its word, `person_limit` the same for a B who is well, blocked or closed | one ending left out; B's line counted |
| **6b** | [R5] **Two at once, one stopped between its facts and its INSERT:** 19 sent, to two people, the first cancelled: 20, not 21. Four open, two askers: 5. (S6e: 29 shown, two askers: 30.) An old and a new account of a line: the count holds | the talk key of A, or of B, left out |
| **6c** | [R5] **Three creates in a circle over three old rows**, x = B→A, y = C→B, z = A→C, each stopped after its rows: all three are made; the same with held rows; A→B and B→A at once, 20 rounds: no 40P01. The detector is checked with the keys in the wrong order | `SKIP LOCKED` in step 3 with the keys left out; keys not ascending |
| 7 | Fact changes while the create waits **(a) for the account key, (b) for a talk key, (c) for A's old row, held by a sweep and by a cancel** [R5], or the accept waits for its key or row (block, busy, sign-out of either, barred, switch; for the create also receiving off, which does not matter at the accept, because a yes is B's own act: corrected while building S6c2): the later state counts. **The test sees in `pg_locks` that the wait took place** [R5] | facts read before the lock; **step 3 left out** [R5] |
| **7b** | [R5] A's old row is held for 3 s: 503 after 2 s, nothing written; **somebody else who asks B 300 ms later gets 201** (the answer is tested, not only the time) [R5b]; the same key again: 201. **B's talk key held for 1.2 s and then the row: 503 after 2 s in all** | no limit; `lock_timeout` 2 s for each statement |
| **7c** | [R5b] **Many wait:** A's old row is held, as many others ask B as the pool has connections: a read of somebody else is answered within 500 ms. While B's talk key is held, somebody whom step 1 refuses gets the 409 at once. The empty INSERT, forced, is in the log as `talk_insert_met_row` | no places; step 1 left out; the word missing in `logging.ts` |
| 8 | Accept: two at once; beside cancel, "not now", sweep, block, closing, **a create of A and one of B** [R5]; friend ring and second accept for a shared person in every role, also a friend's call that replaces an older one | row lock left out; INSERT without `ON CONFLICT` |
| 9 | Loser of 027: request still `pending`, no call, B's own call `conflict`, A's `not_available` | commit instead of roll back |
| 10 | Accept at the last moment. **Held at the row until the time is over, without a sweep: 409 `conflict`, stored `expired`, one event for each; the same when the switch went off meanwhile** [R5]. Held between step 4 and its commit until the time is over: `GET` and list say `pending`, then `accepted` | two readings of the clock; the end judged after B's own state; `closed` by the clock |
| 10b | Accept waits at step 5 for a call that is rolled back; meanwhile suspension, restriction, switch off, B's sign-out: no call, the request stays open. The same wait past `expiresAt` with nothing else changed: the call is made | step 6 left out; state or time of the request read again |
| 10c | B accepts A's second request of the day, A's 20th, and one of five open ones | the comparison of the create |
| 11 | Repeated accept: same session (also after a 503 for the room), other session, after the end, by A | session not compared |
| 12 | Sweep: B in a call when asked: the held row stays; a shown one made while an accept commits: closes; B enters a call: held and ordinary close in the same pass; A in a call: the same; a locked row comes again, **and the sweep has not waited for it** [R5]; the ring sweep fails: requests still end, and the reverse; **each failure is in the written log line with its own word** [R5b] | comparison left out for held ones, or used for shown ones or on A's side; one chain without its own `catch` |
| 13 | S5's test 10 with open requests **and with creates** [R5], 20 rounds, with the real closing; detector checked | requests ended behind the call in the closing (seen by the scan or by a forced order) |
| 14 | No push and no VoIP for any step; nobody with a talk request has `profile_set` false | `delivery.standard` added |
| 15 | Section 11 | each condition of `MUST_END` removed |

- **Tests that wait for a lock** [R5b] (6b to 8, 10, 10b): the listener that notes the pool's connections is added right after the pool is made, before its first query, and the test checks once that it knows all of them. Otherwise it overlooks a wait now and then (F-T-041-1790).
- **Tests with a closing** (1, 7, 8, 13, 15): the key `(0, 0)` is one for the whole test database, so a registration may get 503 after 5 s because of another suite. The test asks again after such a 503 (`againOn503`); it alone is no failure and no success.
- For the screens slice: a yes after `expiresAt`, on the screen and after leaving it; no network; restart after joining and a second phone: neither ends the call; phone clock five minutes wrong: the same countdown; "End" with 503. **New** [R5]: both events lost, B says yes at second 3: A joins before second 20; the first token gets 503 twice, then A joins; the call has already ended: no call screen; no reply to the POST for 60 s: the key is gone, the list is read; the same waiting text for shown and held, also after B changed a setting; each of the five words through the strict decoder, an unknown word and an extra field refused. **New** [R5b]: the first POST answers 503, the second with the same key 201: one request, one wait, no error left on the screen; 503 each time: the sentence with "Try again", and no waiting text before; "Try again" after 60 s reads the list first; three reads of the same request do not lengthen the countdown.
- **Existing tests that change on purpose:** `email-confirmed-at.test.ts:19` (its list gets `talk/facts.ts`), `lock-sites.one-live-call.test.ts` (second place), the scan's tests for the helper list [R5], `contracts.test.ts:745` and `unknownFields.test.ts:249` (two events), `talk.test.ts` (new fact), `talk-schema.test.ts:406` (index, status list). The builder searches for more and names them.

## 13. Old server, old app, slices
- One server instance. Before a rollback past S6: switch off, wait for the configured life of a request (up to 300 s), then end running practice calls. The older server reads talk requests only for a practice call. It has no sweep: what is still `pending` stays so until the new server is back; harmless.
- An old app ignores the two events and shows no card; the request runs out. No forced update.

**Base:** `f96cd1d4`. Until it is on `main`, the slices are stacked on it. All that S6 waited for (T-048 S3b, S4, S6; S5a to S5c3; D-407, D-409) is built or answered.

**The slices are cut anew** [R5b]. The four slices of S5 came out at 1.8 times their estimates together (2337 lines instead of 1300, single ones 1.2 to 3.2 times). The numbers here are my old estimates times 1.8, tests included, and none is over 350. A slice that grows past 400 while it is built is cut again before its review.

| Slice | Content | Lines | Waits for |
|---|---|---|---|
| S6-0 | Section 6 | 150 | - |
| S6a0 | What the create stands on: 031, `lockTalkKeys` and its entry and rule in the scan; `HttpError.code` takes `TalkRefusalCode`, `logCode` also `talk_insert_met_row`; `logging.ts` knows all these words and, as `NoticeCode`, the two of the sweeps; the scan's tests, test 2 (five words), each log word in a written line | 320 | S6-0 |
| **S6a1a** | `facts.ts`: the one statement, the table of facts, both questions, the counts; no route, no lock; tests 1b, 6 | 340 | S6a0 |
| **S6a1b** | The create, steps 1 to 6 with talk keys and rows, own refusals, limits for each minute; tests 2, 4, 4b, 5, 6b, 6c | 350 | S6a1a |
| **S6a1c** | The waiting: the 3 places, the one limit of 2 s; tests 7 (create), 7b, 7c | 280 | S6a1b |
| S6a2 | Both reads, own state; tests 1 (replies, events, reads), 3 (reads), 4 (own state) | 300 | S6a1b |
| **S6b1** | "Not now", cancel, sweep in the ring sweep's timer; tests 3 (these endings), 7 (behind the real sweep and cancel), 12, 14 | 340 | S6a1c, S6a2 |
| **S6b2** | Block (rows by id) and closing; tests 1 and 3 (these endings), 13 on calls put in by hand | 320 | S6b1 |
| **S6c1** | The accept, all steps, `practice-start.ts` and its place in the scan, the repeated accept; tests 9, 10, 10c, 11 | 350 | S6b2 |
| **S6c2** | The accept beside others, and the sweep for the two people after the commit; tests 7 (accept), 8, 10b, 13 with accepts | 330 | S6c1 |
| **S6d1** | The proof of section 11 through the routes: test 15 | 300 | S6c2 |
| **S6d2** | `e2e-practice-call.ts`, the connections measured with everything running, README | 150 | S6d1 |
| **S6e1** | The setting: contract, migration, route, read | 290 | S6c2 |
| **S6e2** | The daily number, index `(recipient, created_at)`, the last case of 6b | 180 | S6e1 |
| S6f | Deleting old requests, the least time of 24 h | 200 | S6b2, the user's answer |
| Screens (app, no number yet) | Among the rest: the five words in the strict `ErrorBody` (`app:api/errors.ts`), the times of reading, throwing the key away, the 503 on asking | - | S6d2 |

**The switch waits for all of them.** S6a1b alone waits without the 2 s limit and without the 3 places; that is known and comes with S6a1c, so its reviewers get this sentence. Each is safe alone, because the switch is off. All server slices critical: Opus and Astra each. In every slice (D-405): search `projects/yaarian/scripts` for the words and events that change, and run `npm run test:e2e` once before the push.

**Verified for revision 5** [R5]: `trial/`, own schema, at most 10 connections, Postgres 16.16. The real block, closing, sign-out, friend's call, hang-up, must-end loop, ring sweep, room preparation and clean-up of `f96cd1d4` on migrations 001 to 030; only the create, accept, "not now", cancel, sweep, 031 and three small places in a copy of the server are mine.
- **1281:** the order of revision 4 deadlocks when each create is stopped after its rows (40P01, with shown and with held rows); revision 5 makes all three. Not forced, revision 4 deadlocked once in several runs of 100 rounds: too rare for a mixed test to find it surely, so test 6c forces it.
- **1282:** switch, sign-out by the route, "receiving off", a bar, each while the create waits behind a sweep and behind a cancel: revision 4 *and the talk keys alone* still show the request to B; revision 5 answers `practice_off`, 401, held, `practice_off`. The same behind the other talk key.
- **1283:** revision 4: 21, 31 and 6; revision 5: 20, 30 and 5.
- **Waiting:** A's old row held for 3 s: A gets 503 after 2.0 s; another asker of B, a moment later, was through after 2.0 s, but in the check those who came together with A mostly got 503 too [R5b]; a pair beside them after 39 ms. B's key for 1.2 s and then the row: 503 after 2.0 s in all.
- **Mixed rounds:** 300 rounds, 3900 creates beside accepts, "not now", cancels, both sweeps, blocks, closings, sign-outs, suspensions, friends' calls and hang-ups: no deadlock, no 500, no broken rule (one open request, one call, all limits, nothing open after a block or closing). After the facts no INSERT waited longer than the 100 ms it was allowed; the check allowed 1 ms, 80 rounds, and none was refused [R5b]. The same checks on revision 4, 60 rounds: the daily limit broken in 35, the five open ones in 30.

**Not verified.** No server code of S6 exists; the prototype sends no events and has a shorter table of facts (no language, no quiet hours). **It has no step 1, so nothing shows yet that a refused person waits for nobody (test 7c); the 3 places and the one limit up to the COMMIT are read in the code, not tried: the trial limited talk keys and rows only** [R5b]. LiveKit was a stand-in that answers after 5 ms, so nobody held a call row for seconds. The socket sends ran without sockets. Not measured: the connections under real traffic (number 15 of the list), and times on the real computer. The numbers in section 5 are guesses.

## 14. Questions to the user
1. **How long do we keep old practice requests that led to no call?** (question 6, D-449, waiting.) They say who asked whom, and when. Only S6f waits for it. **(a) Recommended:** 30 days, as for reports: long enough to look into a complaint about pestering. **(b)** 24 hours, the shortest time that the daily limits and the repeat of a request allow [R5]: less is stored, but a complaint can no longer be checked.
2. **What does the app say while somebody waits for an answer?** [R5] The other person may never get the request, and the app must neither promise an answer nor give that away. The sentence is the same in both cases. Only the screens wait for it.
   - **(a) Recommended:** "Waiting for {name}. They may not see this right now. You can cancel at any time." Warmer, and says what one can do.
   - **(b)** "Your request is open for one minute. {name} may not see it right now." Says how long it takes.
3. **What does the app say when a request could not be sent, although the phone has a connection?** [R5b] It is rare: the server was too busy, and the app has already tried twice. Below the sentence stands the button "Try again". The sentence must not name the other person, because it says nothing about them. Only the screens wait for it.
   - **(a) Recommended:** "We couldn't send your request just now. Please try again." Says what did not work.
   - **(b)** "Something went wrong on our side. Please try again in a moment." Says whose fault it is, but not what happened to the request.
