# T-041 S6: asking somebody for a practice call, and the call that starts from it (server)

Design only, revision 1, 2026-12-23. **Commits read:** contract, calls, block, loop, limits, maintenance `68b7f3b3`; token and accept refusals `c0be3fae`; friend requests, profiles, `db.ts`, `auth/replace.ts` and 030 `d1b13879` (contains `fa1db22e`, `bba7ef9c`); app `5c6cf724`. Paths are under `projects/yaarian/services/backend/src` unless they start with `app:` (`apps/mobile/src`) or `shared:` (`packages/shared/src`). A = the person who asks, B = the person asked. **(T)** = tried in SQL on migrations 001 to 028 (section 13); everything else is read, not run.

## 1. Recommendation
1. **Two kinds of "no" for A, not nine.** If A cannot see B's profile (blocked, closed, suspended, signed out, unknown), the server answers 409 `not_available` at once: A learns nothing that the profile's 404 does not say. If A *can* see B, but B cannot or does not want to be asked now (in a call, receiving off, quiet hours, barred, email not confirmed, already five open requests), the request is **stored but never shown to B** (`held`, as in T-048 S4) and runs out. A sees what A sees when B just does not answer.
2. **One open request for each asker**, held by a unique index, so nobody can ask ten people at once.
3. **The accept is one transaction**: take the request, then insert the call as `accepted`; the INSERT is the last statement that can wait. 027 decides if either person is in another call.
4. **No push in the first version, 60 seconds stay.** Requests reach only an open app.
5. **Contract:** two events, three words about oneself or the refusal, one fact. No word tells A more about B than `closed`.
6. Four slices after a small contract PR. `talk/**` becomes a critical path; it is not one today.

## 2. States of a request
Stored word (026, plus one) and what the two see. A request changes once (guard of 026).

| Stored | Who or what | A reads | B reads (never if held) |
|---|---|---|---|
| `pending` | created | `pending` | `pending` |
| `pending`, time over, not yet swept | clock | `closed` | `closed` |
| `accepted` | B accepts | `accepted` + `callId` | the same |
| `cancelled` | A cancels | `cancelled` | `cancelled` |
| `declined` | B says "not now" | `closed` | `closed` |
| `expired` | sweep, or the next write that meets it | `closed` | `closed` |
| `withdrawn_call` | sweep: A or B entered a call **after** the request was made | `closed` | `closed` |
| `withdrawn_block` | block, in either direction | `closed` | `closed` |
| **`withdrawn_closed` (new)** | A's or B's account is closed (T-048) | `closed` | `closed` |
| `withdrawn_staff`, `withdrawn_switch` | nobody in S6: the accept refuses at once and the request runs out within 60 s; T-025 may use the first | `closed` | `closed` |

`withdrawn_closed` is new because staff must not read a closing as a block; A and B cannot tell the two apart.

## 3. What A sees
"Seen" = B gets the card. Order of checks: section 5.

| Case | Reply to A | B | Then, for A | Ask B again |
|---|---|---|---|---|
| B says "not now" | 201 | seen | `closed` when B taps | yes, within the limit |
| B does not answer | 201 | seen | `closed` at `expiresAt` | the same |
| B in a call or being rung; receiving off; quiet hours; barred; email not confirmed; five open requests | 201 | **held** | `closed` at `expiresAt` | the same |
| B blocked A's *old, closed* account after its closing, and A asks: A is line-blocked (T-048 4.2) | 409 `not_available` | nothing | A does not find B anyway | 409 |
| A blocked B's *old, closed* account, B is the new one | 201 | **held** | `closed` at `expiresAt` | the same |
| Blocked, closed, suspended, banned, unknown, not adult, no profile, no sign-in (stranger) | 409 `not_available` | nothing | profile 404 | 409 |
| The language is no longer in B's profile | 409 `not_available` | nothing | public in the profile | 409 |
| B is a **friend** without a sign-in | 201 | seen by nobody | `closed` at `expiresAt` | yes. A 409 would tell a friend of the sign-out (T-048 5) |
| B blocks A, or closes the account, while the request is open | - | card goes | `closed` at that moment, as "not now" | 409; profile 404, as after any block |
| B enters another call while it is open, held or not | - | card goes | `closed` at that moment | yes |
| The server was restarted | - | - | no event; at `expiresAt` the app shows the end by itself, `GET` says `closed` | yes |

- **One text for every row** in the app, and the same next step: "No practice call this time. {name} may be busy." Never "declined", "offline" or "in a call". While waiting: "If {name} is free, they can answer within a minute." That is true for a held request too.
- **What still shows:** an end before `expiresAt` was not simply missed (accepted in the contract, `shared:talk.ts:55-59`). It fits "not now", a block and another call alike.
- **Why not 409 for a busy B** (what the comment in `talk.ts:59` suggests): the profile is visible, so 409 would mean "in a call, or barred, or no email, or quiet hours". Someone who asks each minute could then read off when B is on the phone and when B sleeps. S3 rejected "201 and never ring" for friend calls because it needs a call outside the limit; a held request costs one row.
- **The price:** A waits up to a minute for somebody who was never asked, and can cancel at any time. If many people have no confirmed email, the feature feels empty. B's own settings must say so to B ("Confirm your email to be asked"; screens slice).
- **Time:** all facts come from one statement that always reads all of them, so no reason is quicker than another. Shown and held take the same statements; the difference is a delivery after the commit.
- **Two people ask each other at the same moment:** the pair key puts them in a row. The second gets 409 `conflict`, reads the list, finds the other's request and can accept it with one tap. The server never turns two requests into a call: that would start a call without the tap of the person asked.
- **If B's first request was held,** B's partner does not know of it, so it must not get in their way: the pair index counts visible requests only (T). A then sees B's request arrive while A's own is open, and can guess that B had not seen A's. Accepted: only B's own act brings it about, and never for a block, because a line-blocked person cannot ask.

**What B sees:** the card with A's id, language and prompt; the name comes from A's profile, read when the card appears. "Not now" sends no word to A but `closed`. An ending by A's block or closing reads `closed`, A's own cancel `cancelled` (S5 row 20: not worded more exactly). B never learns that a request was held, that A was barred, or how often A asked.

## 4. Pushes, quiet hours and the 60 seconds
- **No push in S6.** A push needs seconds to arrive, and then a look, an unlock, a start, a connection and a decision. Few people manage that in 60 s; the others open the app for a request that is gone. In quiet hours it must not come at all. `talk.request.received` stays in the push contract, unused.
- **What it means for A:** B can only answer with the app open. With few users most requests to strangers will run out. The server must not help A by showing or refusing on "B is online": that would show everybody when B is there. The answer to "who is there now?" is open-to-talk, where B switches it on (D-250, D-251), not this slice.
- **60 seconds are right without a push:** whoever has the app open sees the card at once, and A may have only one open request, so longer means only longer waiting. **With an ordinary push I would take 180 seconds** (the contract allows 300), in the same change. The two numbers belong together.
- **Quiet hours and "receiving off" hold a stranger's request**, also while B uses the app: when a friend may not ring, a stranger may not ask. Default is on, no quiet hours (`001_core.sql:12-13`).
- VoIP: never. Practice calls do not ring (026, `calls_talk_stage_check`).

## 5. Routes
New folder `talk/`: `routes.ts`, `facts.ts` (the statements), `end.ts` (block, closing, sweep). Every reply `cache-control: private, no-store`. All: 400 `invalid_request`, 401 `unauthorized` (no sign-in, or not active), 429, 503 as today.

| Route | Reply | Refusals, in this order |
|---|---|---|
| `POST /v1/talk-requests` `TalkRequestCreate` | 201 `TalkRequest`; **repeat with the same key and choice: 200, the request as it is now**, before every other check but 401 | 409 `conflict` same key, other choice. Then A's own state: 409 `practice_off` (switched off, or A barred); 409 `email_not_confirmed`; 400 language not in A's profile; 409 `conflict` (A in a call, A has an open request, or B's visible request to A is open); 429 (A's limits). Then B: 409 `not_available` |
| `GET /v1/talk-requests` | `{ items }`: open ones that I may see, and an accepted one whose call still runs | - . No list of past requests: nobody can look up who said no |
| `GET /v1/talk-requests/:id` | `TalkRequest` in any state | 404 for a stranger, an unknown id, and the recipient of a held one |
| `POST /v1/talk-requests/:id/actions` `accept` | 200 `TalkCallView` | 404 as above, or not the recipient; 409 `conflict` (closed, run out, B in a call, other session); 409 `practice_off`, `email_not_confirmed` (B's own); 409 `not_available` (A or the pair, one word for all); 503 room not ready |
| `decline` (B), `cancel` (A) | 200 `TalkRequest`; the same person's repeat gives 200 again | 404; 409 `conflict` if it ended in another way |

- After `conflict` the app reads the list or the request and shows what is there. **If A's cancel meets an accept, the app must end that call at once:** A has said stop.
- The refusal reason goes into `logCode` only, never with ids.
- Repeated accept: the request is `accepted`, so no lock on it. `lockCall(id, me, live)`, `isAcceptingSession`, then `roomDecision("token")`; same call while it runs, afterwards or from another session 409 `conflict`.

### Limits
**What exists:** per minute, Redis, `limits.ts:7-9`: friend requests 10, calls 6, room tokens 20, reports 10, discovery 30, profile reads 120. In the database only 026's one open request for each pair, and a new account's restrictions and three accounts in 30 days (`auth/replace.ts:104`). **Nothing limits talk requests by day, by person or by recipient.** Missing, all numbers are assumptions:

| Limit | Number | Where | Beyond it |
|---|---|---|---|
| Creates per asker and minute | 10 | `limits.ts`, `talkRequests` | 429 |
| Actions per person and minute | 30 | `limits.ts`, `talkActions` | 429 |
| Open requests per asker | 1, a rule and not a setting | unique index (T) | `conflict` |
| Requests per asker in 24 h | `TALK_REQUESTS_PER_DAY` 20 | count in the facts | 429 |
| From A to the same B in 24 h, without a call | `TALK_REQUESTS_PER_PERSON_PER_DAY` 2 | count in the facts | 429 |
| Open visible requests for one recipient | `TALK_OPEN_FOR_RECIPIENT` 5 | count in the facts | held |
| Life of a request | `TALK_REQUEST_TTL_SECONDS` 60 (max 300) | stamped | - |
| Length of the call | `PRACTICE_CALL_MINUTES` 30 (max 60) | stamped | ends |

- Every ending without a call counts alike, held and cancelled ones too. If only a "not now" counted, the 429 would show it.
- The counts cover A's whole **line** (`line_id`, T-048), so a new account does not start at zero. **Never B's line:** a 429 on B's new account would reveal who it is.
- One open request for each asker also keeps the counts exact. The five for a recipient can be passed by a few when several ask at once; harmless.
- Not in S6: a switch "no practice requests at all" (receiving off does it), "not this person again" (block does it).

## 6. Contract changes (S6-0, orchestrator)
1. `signaling.ts`: **no event for a talk request exists.** New: `talk.request.received` `{ request }`, to B; `talk.request.updated` `{ request }`, to both, without the recipient of a held one. v2 and v3 take them over by themselves; `SERVER_EVENT_TYPES` and the case list of `app:../__tests__/unknownFields.test.ts` grow by two.
2. `talk.ts`: `TalkRefusalCode` = `not_available`, `email_not_confirmed`, `practice_off`. **`not_available` is only in a comment today** and unknown to `HttpError` (`http.ts:5-8, 16`). The last two are about the person who acts. The reason for `practice_off`: without it, a barred person would be told of each person in turn that they are not available, and would go on asking.
3. `PracticeRequestFacts` and `PracticeAcceptFacts`: new fact `otherReachable` with the reason `not_reachable` (D-404). At the request: `shown` (`db.ts:268`). At the accept: A still has a sign-in, or the two are friends. Facts are strict, so no caller can forget it.
4. Comments: `:59`, a refusal because of the other person is `not_available`, **or the request is stored and never shown to them**; `withinLimits` includes the recipient's open requests; at the request, `blockedEitherWay` includes "line-blocked", at the accept it does not.
5. `ship/critical_paths.txt`: add `projects/yaarian/services/backend/src/talk/**` (the human merges).

## 7. Migration 031 (next free number), `talk_requests` only
- `held boolean NOT NULL DEFAULT false`. The guard of 026 already refuses to change it (T).
- `talk_requests_status_check` again, with `withdrawn_closed`.
- `pending_talk_request_pair` again, with `WHERE status = 'pending' AND NOT held`. With 026's form a held request would answer B's own request with `conflict` and so betray itself (T).
- New: unique `(requester) WHERE status = 'pending'`; plain `(recipient) WHERE status = 'pending'`; plain `(requester, created_at)`.
- First statement `LOCK TABLE talk_requests IN ACCESS EXCLUSIVE MODE`; no other table is locked. The table is empty until the switch is on.

## 8. Creating a request
1. `rate.check`; one snapshot: 401, repeat of the key, own state, B's state. A refused person waits for nobody.
2. `change`: `lockMembership(A, B)` (pair key exclusive, as for a friend request). Look for the key again.
3. Tidy up: A's own run-out requests and a run-out one from B to A become `expired`, `ORDER BY id FOR UPDATE SKIP LOCKED`, with their events.
4. **One statement** reads all facts of both people, the counts and the time, then decides: own refusal; `callEligibility("practice", "request")`. Its reasons `busy`, `restricted`, `email_not_confirmed`, `over_limit` (B's five) mean **held**, and so do receiving off, quiet hours and "A blocked B's closed account" (`lineBlockedSql(B, A)`). Every other reason is 409 `not_available`. An unknown reason refuses.
5. `INSERT … ON CONFLICT DO NOTHING`; no row: read by key, then 409 `conflict`. If not held: event to B.

- The key is stored in lower case (026). The same key at the same moment for two people: the unique key lets one through, the other gets `conflict`.
- `connectedSql` (`db.ts:237`) does **not** learn talk requests. T-048 4.2 calls an open one "connected"; the point of that is that it goes on, and it does, because the accept does not ask about line-blocks. For its few seconds nobody needs discovery to agree. The app keeps the name it has already read.

## 9. The accept
After a plain check (404, 401, role, state) one transaction:

| # | Step | If not |
|---|---|---|
| 1 | Account keys shared, pair key **shared** | waits for a block, a closing |
| 2 | `SELECT … FROM talk_requests WHERE id FOR UPDATE` | not `pending`: 409 `conflict`, or the repeat of section 5 |
| 3 | **One statement**, after the last wait but one: facts of `PracticeAcceptFacts`, B's own ones apart, and the time | B's own: `practice_off`, `email_not_confirmed`, `conflict`; else `not_available`. The request stays open and runs out |
| 4 | `WITH t AS MATERIALIZED (SELECT clock_timestamp() AS now) UPDATE … SET status = 'accepted', closed_at = t.now … AND expires_at > t.now` | run out: `expired`, event, commit, 409 `conflict` |
| 5 | `INSERT INTO calls (kind 'practice', talk_request_id, caller A, callee B, state 'accepted', created_at = accepted_at = t.now, planned_end_at, accept_session_digest) ON CONFLICT DO NOTHING` | somebody is in another call: **roll back everything**, the request is open again; B's own call `conflict`, else `not_available` |
| 6 | Events after the commit: `talk.request.updated` (`accepted`, `callId`) to both | |

- One time for steps 4 and 5: with two readings of the clock, `closed_at` could fall behind `expires_at`, and 026's check would make a 500 of it. 600 accepts around the last moment: 464 calls, 136 run out, no error (T).
- `talkRequestBindsCall` is checked on the row and the values of step 5; 026's foreign key checks it again.
- After the commit, as for a friend call: `prepareRoom` (then `call.accepted` to both, 503 if the room is not ready; `reconcileAcceptedCalls` goes on trying). Then one sweep for these two people, which closes their other open requests. If it fails, the timer does it.
- Steps 4 and 5 live in `calls/practice-start.ts`, so that calls are still made only in `calls/`. S0-12a (`lock-sites.ts:603`) allows exactly this second place, and its scope gets `talk/`.
- **The other cases:** two accepts: the row decides (T). Accept beside cancel or "not now": the row; the loser gets 409 `conflict`. Beside a block: the pair key; the block first: `closed`; the accept first: the block ends the call. Beside a closing: the account key, the same. Another call of either person, or a friend's ring at the same moment: 027 decides (T for practice); the friend who loses gets `receiving_off` as today.

### Locks
Order: account keys, pair key, call key, **`talk_requests`**, call row, `room_cleanup`.

| Path | Takes | Can wait for |
|---|---|---|
| Create | keys, pair exclusive, tidy (`SKIP LOCKED`), INSERT request | another change of A's own open request |
| Accept | keys, pair shared, one request, **INSERT call, last** | whoever makes or ends another call of A or B |
| Decline, cancel | keys, pair shared, one request | the accept |
| Block (S5) | keys, pair exclusive, requests of the pair, call row (`SKIP LOCKED` from S5c2) | sweep |
| Closing (T-048) | account key exclusive, `sessions`, `accounts`, requests by id, call row `SKIP LOCKED` | sweep |
| Sweep | requests by id, `SKIP LOCKED` | nobody |
| Hang-up, token, join, the loops of S4d and S5c1, clean-up | as in S5, section 5; **no request row** | as there |

**No circle.** (1) Nobody who holds a call row, or has written a call, asks for a request: only the paths of the last row hold calls without having passed `talk_requests`, and none of them reads it with a lock. A change of `calls.state` does not touch the columns of the foreign key to `talk_requests`. (2) The accept waits at step 5 only for a transaction that has already inserted or ended a call, and such a transaction waits for nobody afterwards (S3, section 3). While it waits, it has no entry of its own in 027's index. (3) Who waits for a request row or for A's index entry waits for an accept, a decline, a block, a closing or a sweep; each of them ends by (2) or without waiting. (4) Keys come first everywhere, in ascending order.
**(T)** 150 rounds of five people in a ring, with double accepts, blocks, a closing, sweeps, hang-ups and new requests at once: 259 calls, no deadlock, no error, nobody in two calls, no `accepted` request without a call. A deliberate circle was reported. **Rule for S5c3:** ending the call stays the last thing a closing does that can wait.

## 10. Running out, block, closing
- **Sweep** (`talk/end.ts`), each second, after the ring sweep in the same timer (`app.ts:254-259`), so it needs no further maintenance connection. One statement, at most 100 rows: time over: `expired`; A or B has an accepted call with `accepted_at > created_at`: `withdrawn_call`. The comparison matters: without it a request held because B was in a call would close after a second and so say "in a call" (T). A held row closes by the same statement and in the same second as an ordinary one (T-048 S4).
- **Restart:** nothing is lost, the state is in the table. The first sweep ends what is over; reads show `closed` before that.
- **Block** (`safety/routes.ts`): the UPDATE that S5a put there gets `RETURNING *` and sends `talk.request.updated`, without the recipient of a held one. Order in the transaction as today.
- **Closing** (T-048): `endRequestsOf` gets a sister, `endTalkRequestsOf`, right after it: `expired` or `withdrawn_closed`, events to the other person only. The new account starts without requests; blocks and restrictions are copied already. `USED` (`auth/replace.ts:149`) learns: made a talk request; or answered a visible one (`accepted`, or `declined` unless the account is closed), as for friend requests.
- Suspension, restriction and the switch need no hook for requests: the accept refuses from that moment, and nothing lives longer than 60 s.

## 11. Before the switch may be turned on
**S6d proves from beginning to end**, through the real routes and two sockets, a call made by asking and accepting, with both tokens given out: (1) suspension, (2) ban, (3) restriction, (4) switch off, all by SQL; (5) block by either person; (6) closing; (7) time up; (8) hang-up. Each time: call ended within 5 s with the right `end_kind`; for 1, 2, 3, 5 and 6 the other person gets the same as in 8; token and join refused; clean-up recorded; both can start a new call. The same for an *open* request in 1 to 6: B's accept makes no call. `scripts/e2e-practice-call.ts` does ask, accept, tokens and hang-up against the real LiveKit (D-405).
**README list for the person who turns it on:** S1 to S6 and S5c1, c2, c3 merged; T-048 merged; the 30-second loop proven and on (D-302); email task in use; attendance retention decided (D-299); legal and age-signal work; screens; the separate yes (D-276).

## 12. Tests, red first

| # | Test | Mutant that must turn it red |
|---|---|---|
| 1 | **Twin test:** two fresh pairs, everything A gets (replies, events, reads, a second ask, 429) for an unanswered request against each reason for `held`; and block and closing against "not now" | `not_available` for one of them; event to B left in; held closed early |
| 2 | Every 409 `not_available` has the same body and headers; the log names the reason | reason in the reply |
| 3 | B of a held request: list, `GET`, three actions, events, after each ending; also when B asks A | `held` missing in one place; 026's pair index |
| 4 | Own state before B's: each own refusal with a B who would also refuse | order swapped |
| 5 | Repeat of the key: same row, also after the end and after a block; other choice 409; the same key twice at once | repeat after the checks |
| 6 | Limits: 20, 2 and 5; held and cancelled count; over the line; B's new account gives no 429 | one ending left out; B's line counted |
| 7 | Fact changes while the create or accept waits for the key (block, busy, sign-out, barred): the later state counts | facts read before the lock |
| 8 | Accept: two at once; beside cancel, "not now", sweep, block, closing; friend ring and second accept for a shared person in every role | row lock left out; INSERT without `ON CONFLICT` |
| 9 | Loser of 027: request still `pending`, no call, B's own call `conflict`, A's `not_available` | commit instead of roll back |
| 10 | Accept at the last moment | two readings of the clock |
| 11 | Repeated accept: same session, other session, after the end, by A | session not compared |
| 12 | Sweep: B already in a call when asked: stays open; enters one: closes, held and ordinary in the same pass; a held row is skipped and comes again | `accepted_at > created_at` left out |
| 13 | S5's test 10 with open requests, 20 rounds; detector checked | - |
| 14 | No push and no VoIP for any step | `delivery.standard` added |
| 15 | Section 11 | each condition of `MUST_END` removed |

**Existing tests that change on purpose:** `email-confirmed-at.test.ts:20` (its list of files that may read the column gets `talk/facts.ts`), `lock-sites.one-live-call.test.ts:36` (second place), `contracts.test.ts:745` and `unknownFields.test.ts:244` (two events), `talk.test.ts` (new fact), `talk-schema.test.ts` (index, status list). The builder searches for more and names them.

## 13. Old server, old app, slices
- One server instance. Before a rollback past S6: switch off, wait 60 s, then end running practice calls. The older server reads no talk requests.
- An old app ignores the two events (`app:events/serverEvents.ts`, unknown type: `ignored`) and shows no card; the request runs out. No forced update.

| Slice | Content | Lines, estimated | Waits for |
|---|---|---|---|
| S6-0 | Section 6 | 110 | - |
| S6a | 031, facts, create, both reads, limits; tests 1 (held), 2 to 7 | 420 | S6-0, T-048 S4 and S6, S5a on main |
| S6b | "Not now", cancel, sweep, events of block and closing, `USED`; tests 1 (block, closing), 12, 14 | 380 | S6a, T-048 S3b |
| S6c | Accept, `practice-start.ts`, lock scan; tests 8 to 11, 13 | 400 | S6b |
| S6d | Section 11, README | 300 | S6c, S5b, S5c1, S5c2, S5c3 |

Each is safe alone, because the switch is off. All critical: Opus and Astra each. If S6a grows, both reads move to S6b.

**Not verified.** (T) was SQL with the statements above, not server code: keys, create, accept, block, closing and sweep, with my own simplified versions of block and closing; friend calls, token, join, clean-up and the loops were **not** in the mix, nor were the facts, `line_id`, 029 and 030. The script is `data/t041-s6-trial.mjs`. No time was measured: whether shown and held take equally long is test 1's task. The numbers in section 5 are guesses. That a push is too slow for 60 s is a judgement, not a measurement. Whether both phones reach LiveKit within the 30 s of D-302 is still open there.

**Missing in the brief:** the events and the word `not_available` (section 6); `talk/**` as a critical path; limits that a new account would reset; the email column's test. **For the backlog:** nobody deletes old talk requests. They say who asked whom; I suggest 30 days, as for reports, except those a call refers to, and it must be settled before the switch.

## 14. Question to the user
**When our staff have barred somebody from practice calls, do we tell that person?** Nothing waits for the answer; it changes one line.
- **(a) Recommended:** yes, in neutral words: "Practice calls are not available to you right now." They stop asking in vain, and nobody else learns of it.
- **(b)** No: every request looks as if nobody had time. It hides the bar for a while, but we would be misleading the person.
