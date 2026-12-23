# T-041 S4: `rooms/` learns the kind of a call, and a call that nobody uses ends

Second version, with the human's answers (D-302: 30 seconds alone). Checked against `4e98401d` (#197), S3a at `3208f1f2` (#205, in review) and the contract on `main` (`packages/shared/src/talk.ts`).
S3b is not built: section 9 lists what S4 needs from it. Paths are under `projects/yaarian/services/backend/src/`; `calls:` means `calls/routes.ts`; `app/` means `projects/yaarian/apps/mobile/src/`.
(P) = rests on PostgreSQL, (L) = rests on LiveKit, neither run by me. (P-ok) = I ran the SQL on the project's Postgres in one rolled-back transaction.

## 1. Recommendation
1. Token and join check ask **one function**, `roomDecision`, which picks the facts by `call.kind` and calls `callEligibility`.
2. **A small loop asks LiveKit every 3 s** who is in the room of each accepted call. After 30 s of answers "fewer than two people" it ends the call through `finishCall`, for friend and practice calls. A lone person waits 30 to 36 s; a token request does not make that longer.
   **By the code, a healthy but very slow join can take longer than 30 s (section 4.3).** Nothing has measured a phone.
3. **Attendance** is written for practice calls only: an allowed join opens a row, LiveKit's leave event closes it. No migration for it. The loop and attendance do not depend on each other.
4. Four server PRs, the first one only `accounts.email_confirmed_at` (028), and one small app PR. The loop is off by a flag, and refused in staging and production until a logged test with a real LiveKit has passed.

## 2. Token, join check, rejoin by kind

| Place that assumes a friendship or a ring time | With a practice row | Smallest change |
|---|---|---|
| `rooms/mint-precheck.ts:35-44` | `friendship!` is undefined: TypeError, 500 | `roomDecision("token", ...)`, state still fixed to `accepted` there |
| `rooms/mint-precheck.ts:29` | reads the ring time only when `ringing`, which a practice call never is | none (the row union narrows; typecheck decides) |
| `rooms/routes.ts:46, 55-61` | TypeError under the locks | `roomDecision("token", ...)` |
| `rooms/join-check.ts:112, 119-123` | TypeError: the check fails closed, the person is removed | `roomDecision("join", ...)`; the lines after it stay |
| `rooms/routes.ts:65`, `join-check.ts:115, 130`, `mint-precheck.ts:30` | the deadline | none in `rooms/`: `callDeadline` and `expireCall` know the kind after S3b |
| `rooms/routes.ts:52-53`, `mint-precheck.ts:32` (D-112); `join-check.ts:91, 377`; `media.ts`, `mint-snapshot.ts`, `sweep.ts`, `webhook.ts` | right already | none |

New `rooms/eligibility.ts`, one function `roomDecision(db, services, stage, context)`:
- `friend`: exactly today's facts (`warmedProjection`, `relationship`, participant, state). `callEligibility` hands them to the same `roomTokenEligibility` (`talk.ts:343-354`), so reasons, order and replies do not change.
- `practice`: one statement reads all database facts (P-ok): switch, block, both statuses, restriction still running, both adult, both emails confirmed, the bound `accepted` request with the same kind, requester and recipient, state,
  `planned_end_at` missing or passed. It runs **after** the last lock wait.
- `open`, an unknown kind, or a friend call without its friendship row: no facts are read and the answer is a refusal; no default branch allows. For `open` and unknown kinds `expireCall` has already ended the call (deadline 0, S3b), so its room is closed too.
- There is no `rejoin` stage: S1 folds it into `join` (`talk.ts:19-24`). Every `participant_joined` gets the full check, the tenth one too.

**Replies.** Friend: unchanged. Practice: every refusal by `roomDecision` is 403 `not_accepted`, the word an ended call gives, so it does not say who or why.
The exact reason goes to the log as a fixed code: an optional `logCode` on `HttpError` (`http.ts`), used at `app.ts:128-129` and allowed in `logging.ts`.

**Email.** `028_email_confirmed_at.sql`: `ALTER TABLE accounts ADD COLUMN email_confirmed_at timestamptz;`, nullable, no default, no backfill, with a comment: a time, never an address, never sent or logged. **No server code writes it before the email task**;
a test scans `src` for a writer. While it is NULL for either person, every practice token and join is refused (`email_not_confirmed`); test S4b-3 proves it for each of the two people. Friend calls do not read it.
**If it goes back to NULL during a running practice call:** the next token or join is refused. Two connected people keep talking until the planned end (30 minutes by default, 60 at most), because S1's list of what must end a live call (`talk.ts:362-364`)
does not name email. If one of them drops, the rejoin is refused and section 4 ends the call. Whoever writes the first "unconfirm" must decide whether it ends live calls, with S5's helper.

## 3. Attendance (`call_attendance`)

| Writer | When | Statement |
|---|---|---|
| join check, `join-check.ts:135-138` | a join is **allowed** and the kind is `practice`; in the decision's transaction, after `completeRow` | `INSERT ... ON CONFLICT (call_id, participant_sid) DO NOTHING`, time = database clock |
| webhook, a new branch beside `webhook.ts:76` | `participant_left` | one `UPDATE` by call, room SID and participant SID `WHERE left_at IS NULL`, source `event` |
| last step of the maintenance pass (`app.ts:222`), database only | a call ended more than 60 s ago and a row is still open | `left_at` = the call's end, source `unknown`, which never counts |

- **The INSERT must not throw an allowed person out.** 026 checks the form of the SIDs, so a plain INSERT could fail, roll the decision back, and the fail-closed path would remove somebody who may stay. So it runs in a SAVEPOINT; on an error: roll back to it, log one fixed code, keep "allowed" (P-ok).
- **The leaving time is capped at the call's end:** `left_at = GREATEST(joined_at, LEAST(clock_timestamp(), COALESCE(ended_at, 'infinity')))` (P-ok). Without the cap an outage after hang-up would count as talking time.
- A leave never goes to the inbox and never removes anybody. If the database fails, the reply is 503 and LiveKit tries again, about 5 times in 15 s (measured, `docs/join-check.md`, implementation notes 1g-ii).

| Event | Result |
|---|---|
| duplicate join or leave; late join after the call ended | no second row, the first leave wins; denied as today, no row |
| late leave | up to about 15 s too much, never past the call's end |
| leave before its join | the leave finds nothing; the later join opens a row that ends as `unknown` |
| missing join; missing leave | no row; `unknown`. Neither counts |
| old room generation | its join is denied today (`join-check.ts:124-126`), no row; its leave closes only the row of that room and connection |

`reconciled` keeps its meaning in 026 and gets no writer yet. Add one only if the later audit shows that many leaves are lost. `room_finished` and `participant_connection_aborted` are still answered 204 and ignored.
**Friend calls get no rows:** it would be new data about who talked for how long, and nothing uses it.
**How long rows are kept: nothing decides it yet, and no code deletes them** (`calls` rows are never deleted either). Decide it before practice calls are switched on.

## 4. Abandoned calls

**Recommended: asking LiveKit, in its own loop.** With webhooks alone, or with the database alone, "nobody ever joined", "the webhook was lost" and "LiveKit is unreachable" look the same: silence. Ending a call on silence could end a talk.
Only LiveKit's answer tells "nobody is there" from "I do not know". The questions do not belong in the maintenance pass (`app.ts:215-223`): one slow answer would delay ring expiry.

### 4.1 The loop: `rooms/occupancy.ts`, started beside `startSweep` (`app.ts:228-230`), a pass every 3 s, never two at once
1. Plain read of all accepted calls with their `room_sid`. One `media.rooms(ids)`; if it fails, the pass is over and no call got an answer.
2. For each call, eight at a time and with no database connection held, `media.participants(id)`. Count distinct identities.
3. Two or more: the call's count is deleted. Fewer than two, in a present or an absent room: a **short look**; the first one starts the count.
4. When the short looks span 30 s, end the call at once (section 5). Ends run one after another.

**"Without a break":** first to last short look at least 30 s, and never more than **10 s** between two of them, else the count starts again. Normally **11 looks**, never fewer than **4**. Counts live in memory, on the monotonic clock (M1 runs one instance).
**A lone person waits** 0 to 3 s until the first look, then 30 s, or 33 s when a pass comes a few milliseconds early: **30 to 36 s**. It is one look more, **39 s**, if the call's row is busy just then or somebody's join was allowed since the last look (section 5). This assumes that LiveKit answers every look.

| Live calls | LiveKit requests a second: (calls + 1) / 3 | One pass at 20 ms an answer | at 100 ms |
|---|---|---|---|
| 10 | 4 | under 0.1 s | 0.2 s |
| 100 | 34 | 0.3 s | 1.3 s |
| 1,000 | 334 | 2.5 s | 12.5 s: **nothing is ended** |

A pass longer than 3 s makes ends later. A pass longer than 10 s breaks every count: nothing is ended, the deadline remains, and one fixed-code warning is logged. So it fails toward "not ended".
Before about 500 live calls this needs a cheaper question (for example the number of participants in ListRooms, not verified). M1 expects fewer than 50 (`docs/join-check.md`, 4.5).

### 4.2 What starts the 30 s again

| Rule of the first version | Longer than 30 s alone? How often in a normal call? | Now |
|---|---|---|
| accept | no; once | kept: the count begins with the first look after it |
| room created or repaired | no: before that nobody can be in the room. Once, right after the accept (`calls:536-538`). A token request does not rebuild a room that is there (`rooms/routes.ts:88-98`) | kept: a changed `room_sid` |
| token issued | **yes, again and again:** four tries in one join, 20 tokens a minute (`limits.ts:7`) | **removed** |
| allowed join | yes, when the same person comes back | the **first** arrival of each person starts the 30 s, because being alone begins then. A return does not |
| LiveKit error | yes: with 11 looks, one error in a hundred would double about one wait in ten | "no answer": never counts as empty, and does not restart by itself. Only the 10 s gap does |
| two rooms of one name; somebody listed in a room that ListRooms did not show | normally never happens | same as an error |
| changed facts (provisioning nonce, token time) | yes, like the token | removed; only `room_sid` is compared |
| server start | one more full wait for each restart | kept: the memory is gone, and guessing could end a talk |

- **The usual case:** A is in at 2 s, B never comes, B's app asks for a token four times: the call ends 32 to 38 s after the accept. If A comes only at 20 s, A still gets the full 30 s.
- **Upper bound** when A and B never meet: nobody, then A, then B, 30 s each, so under two minutes. Each arrival counts once.
- **Somebody who gets a token at second 29 has no protection.** If they are listed at the last look, the call goes on; if not, it ends in front of them (section 4.4). Any protection would make the lone person wait longer than the human chose. If late healthy joins are measured, the human decides.

### 4.3 Is 30 s safe for healthy calls? By the code: not in the worst case
The app's own limits, each step just inside its limit, counted from the accept in the database:

| Step | The person who accepts | The caller |
|---|---|---|
| learns of the accept (`app/calls/callReads.ts:4-6`) | the reply; if it is lost, a poll after 2 s that takes up to 5 s: **7 s** | the event; if it is lost, the running poll (5 s), a pause (2 s), the next poll (5 s): **12 s** |
| sound start and token together (`app/calls/tokenProvider.ts:5, 53`) | 10 s, so 17 s | 10 s, so 22 s |
| WebSocket 10 s (`app/calls/liveKitSignaling.ts:5`), then the SDK's own 5 s for the join answer (`SignalClient.ts:175, 654-661`) | 15 s, so **32 s** | 15 s, so **37 s** |
| peer connection: the app sets no limit, so the SDK's 15 s (`defaults.ts:39`) | 47 s | 52 s |

- LiveKit probably lists a person at the third row (it has a state "joining"), at the latest at the fourth (L). The microphone's 8 s (F-T-039-185) come later and do not count.
- **The difference between the two people decides:** the second must be listed within about 30 s of the first. If one is listed after 2 s and the other at the limit, the call may end at 32 s: a margin of **0 for the person who accepts and minus 5 s for the caller** (minus 15 and minus 20 by the fourth row). If every answer takes one second and no event is lost, both are in after about 5 s and the margin is about 25 s. That is an assumption, not a measurement.
- **Cold start.** Friend call: both apps are open at the accept, and an app that restarts never comes back into an accepted call (only `call.ringing` opens one, `CallController.ts`, `onRing`). Practice call: the asker's app may be closed when the other person accepts. Then push, app start and sign-in come on top, and no code limits them. **This is the case most at risk; S6 and the practice screens must measure it on their own.**

**The phone test must measure,** from the accept (server clock) until LiveKit lists each person; on the phone "learned", "token", "join answer", "connected"; and how long LiveKit still lists a phone whose network is cut:
- both on Wi-Fi, both on mobile data, one on each, and one on a weak mobile signal: 20 calls each, roles swapped halfway, and 10 more each with the accept event dropped.
- **The planned phone test cannot do this as designed:** all its traffic goes through the USB cable (`adb reverse`, `t039-s4-harness.md`, section 3, step 5). It shows only the phone's own share. Wi-Fi and mobile data need a test server that phones reach over `wss://`.
- **Back to the human before calls are switched on:** the numbers in any case, and as a decision if a healthy second person is ever listed more than 20 s after the first, or if the server ends one healthy call.

### 4.4 Somebody comes with a valid token after the end
A token lives up to 60 s, and LiveKit admitted one up to 59 s after that (D-004). It is still refused:
1. **The room is gone.** `finishCall` queues the clean-up in its own transaction; that removes both identities, deletes the room and confirms it (`media.ts:299-323`). LiveKit makes no room for a joiner (`auto_create: false`); `backend.test.ts:1927` proves the refusal of a valid token.
2. **If the room is still there,** the join check decides: the state is not `accepted`, so `allowed` is false (`join-check.ts:115, 127`), the clean-up becomes due now (`:141`) and the person is removed (`:148`). `join-check.test.ts:170` proves it for `ended`.
3. **A new token** is refused with 403 `not_accepted` (`rooms/routes.ts:61`), and the app does not ask again (`tokenProvider.ts:43`).
4. The token names this one call, so it opens no other. While LiveKit cannot be reached, D-004 holds, as after any hang-up.

They read "The call ended." if the `call.ended` event comes first, otherwise today "The call lost its connection." (`app/viewmodel/callUi.ts:38`). Section 10 corrects case 3.

### 4.5 The cases

| Case | Server | What people see |
|---|---|---|
| nobody ever joined | ends 30 to 36 s after the room was ready | the app reads "ended" when it opens again; both can call and be called |
| one joined and the other never did, or one of two dropped | ends 30 to 36 s after being alone began. After a drop that is when LiveKit stops listing the other (L) | section 10 |
| both left | hang-up: at once, as today. Both vanished: as for nobody | "The call ended." |
| short drop and rejoin | two people in one look within the 30 s: nothing ends | nothing. Today the app itself ends the call on a full drop (D-280, `CallController.ts:407`) |
| LiveKit unreachable | the loop ends nothing; more than 10 s without an answer starts the wait again. At the deadline `expireCall` ends the call; clean-up and provisioning records stay until reconciled (D-001) | connected audio goes on (D-004) |
| missed webhook; server restart | no effect; the wait starts again | nothing |
| room never created (uncertain create) | LiveKit answers "no such room": ends. The provisioning record is not touched; the clean-up handles it as after a hang-up | "ended" |
| somebody comes back again and again, each time for less than 3 s | can end although they came back: only a look that sees two people starts the wait again, an allowed join does not. To be decided before the app learns to rejoin (F-T-041-843) | today the app ends the call on a full drop (D-280), so it should hardly happen |

**It cannot end a talk:** two people in one answer delete the count. **What is left:** between the last look and the commit (normally milliseconds, at most 3 s) the second person can arrive while their join event is lost or still waiting. Then the call ends although both have been there for up to 3 s.
The end is `finishCall(..., "ended", "lost")`, so S0-12 of S3a needs no exception. Friend rows keep `end_kind` NULL (S3 note). The wire reason stays `ended`.

## 5. Locks

| Path | Locks, in order | Can it deadlock? |
|---|---|---|
| token, join check | as today; the practice facts are plain reads after the last wait | no new lock |
| attendance INSERT | under the join decision's locks: key-share on `call_refs` and `accounts` (foreign keys) | no transaction locks these rows in a conflicting mode (`calls:53-57`, 022). It is never in a transaction that wrote `calls.state`: an ended call is not "allowed" |
| leave UPDATE, closing pass | only the attendance rows, one statement, own transaction; `calls` is a plain read | they wait for nothing else, so no cycle (P) |
| loop, asking | none, and no connection | - |
| loop, ending | `lockCall(db, id, undefined, true)`: account keys shared, pair key shared, call row FOR UPDATE; then `room_cleanup` in `finishCall` | the same order as a hang-up |
| 028 | ACCESS EXCLUSIVE on `accounts`, its only table | waits for running transactions, holds nothing they need |

- **S3a's rule holds:** the loop writes `calls.state` in `finishCall` and after that touches only this call's `room_cleanup` row. Whoever holds that row (`cleanRoom`, `media.ts:246-249`) holds the call row too, so the loop met it before the write. One call per transaction, never many.
- `lock_timeout` is 2 s in the ending transaction (`cleanRoom` can hold a call row across several LiveKit requests); on a timeout the next look tries again.
- **After the last wait**, one statement reads state and `room_sid` again. The call ends only if it is still `accepted`, the room is the same, the count is still there, no arrival is marked, and the last look is **at most 3 s old** (one interval; the old 5 s would be longer than the time between two looks). Otherwise the next look decides. No LiveKit request runs under these locks.
- `join-check.ts:135` marks an allowed join of somebody whom the last look did not show (`services.occupancy?.arrived(id, identity)`) while it holds the call row; the loop reads the mark while it holds the same row. So either the call has ended and the join is refused, or the end waits for the next look. If that join rolls back, one look is lost.

## 6. The open findings of the sweep (D-179, D-188) and this loop

| Findings | About | Does it apply to the loop? |
|---|---|---|
| 2003, 2132, 2243 | one LiveKit error removes a person who may stay; a failed removal is kept only in memory; refusing `swp_` event ids drops joins | **No, none of them.** The loop removes nobody and reads no events. An error is "no answer". Its memory holds only counts, and losing them means waiting longer |
| 2024, 2204 | paging or queue order misses rooms | **No paging:** every pass asks about every accepted call. The price is the limit on size in section 4.1 |
| 2025, 2206, 2244 | a promised upper time does not hold with slow answers | **Yes.** 30 s is a minimum; "30 to 36 s" holds only while a pass is shorter than 3 s. Slow answers make it later, never earlier |
| 2241, 2261 | which clock decides, and what if the facts changed meanwhile | **Yes. Answered in section 5:** state and room compared after the last wait, last look at most 3 s old, else no end |
| 2242 | one failed shared request skips a suspended person | **Partly.** A failed ListRooms skips the pass. That only delays an end; suspended people are S5's and the join check's work |
| 2245 | more database connections than planned | **Yes. Answered:** at most one of the three maintenance connections at a time, none while asking; test S4d-8 |

## 7. Old server, new tables, rollback
- **028:** an older server ignores the column; no down migration. **Attendance:** it writes none; rows left open become `unknown` later and never count.
- **The loop** keeps nothing in the database. With the flag off, or on an older server, calls end at their deadline again.
- **An older server with a practice row** (possible only after S6): no token, and every join is removed. Before a rollback past S4b: the drain of the S3 note, section 5.
- **Flag** `CALL_OCCUPANCY_ENABLED`, default off. Outside development and test, beside the sweep's rule (`config.ts:88-90`), the start is refused when `config.CALL_OCCUPANCY_ENABLED !== OCCUPANCY_PROVEN`, with `const OCCUPANCY_PROVEN = false`.
  When the real-LiveKit test has passed and is logged, **that one line becomes `true`**. From then on staging and production require the loop, so nobody can forget it. The sweep's rule does not change.

## 8. Tests, red first, and mutants
No sleeps: time is an argument of the pass, LiveKit is the existing stub (`test-room-media.ts`), races use `PairLockScenario`.

**S4a:** (1) upgrade: old accounts and a newly registered one have NULL, no default; (2) no reply shows the time (pattern `account-created-at-privacy.test.ts`); (3) the writer scan, with a planted writer that it finds.
**S4b, new `rooms-kind.test.ts`:** (1) practice: caller and accepting session get a token, both joins stay; (2) every practice fact wrong, one at a time: no token, join removed, same status and body for every reason, exact code in the log;
(3) `email_confirmed_at` NULL for the caller, then for the callee: refused; both set: allowed; set back to NULL: rejoin refused; (4) `open` and an unknown kind (from a stubbed row, the table refuses it): no token, join removed; (5) a block or switch-off that commits while the mint waits for its lock wins.
**S4c, new `attendance.test.ts`:** (1) **a participant SID that 026 refuses: the join stays allowed, nobody is removed, no row, one warning**; (2) **hang-up, then a leave an hour later: `left_at` equals the call's end**;
(3) each row of the event table in section 3; (4) a friend call writes no row; (5) a leave completes while another session holds the call row.
**S4d, new `occupancy.test.ts`:** (1) nobody, for friend and practice: alive when the looks span 29 s, ended at 30 s, clean-up queued, both people free; (2) **A alone from second 2, B gets a token at 5, 12, 20 and 29 s: ended by second 38**;
(3) two people for an hour: never; (4) A arrives at 20 s: alive at 49 s, ended at 50 s; A leaves and returns: no new 30 s; (5) one failed look: no change; 11 s without an answer: the wait starts again; an hour of errors only: not ended; (6) a new `room_sid`, a new loop object: starts again;
(7) LiveKit down until the deadline: ended by `expireCall`, records kept; (8) at most one connection, none while asking; no LiveKit request while a lock is held; (9) parked behind the call lock: B's join allowed, a hang-up, a new room, or 4 s pass: the loop does not end the call; a token issued: it does;
(10) staging and production refuse the flag now, and refuse its absence once the constant is `true`; (11) an uncertain create: ended, its record kept; (12) after the loop's end, a join with a valid token is denied and removed, a new token is 403; (13) a pass of more than 10 s: nothing ends, one warning.
**S4e (app):** each text of section 10 at its time; a person already in the room when we connect; a block after 1 s and a hang-up give the same text; no text names a number.

Unchanged and green: `rooms-s4*`, `join-*`, `admission*`, `webhook-*`, `sweep*`, `room-generation`, `stale-room`, `accept-marker`, `lock-sites.*`, `pr105-*` to `pr162-*`, and those of S3a and S3b.

**Mutants, each must turn a test red:** practice facts sent as friend facts; unknown kind allowed; one email instead of both; restriction without its end time; facts read before the lock; no savepoint; no cap; rows for friend calls; leave matched without the room SID;
error counted as empty; an error restarts the count; `< 2` changed to `< 1` and to `<= 2`; 30 s changed to 27 and to 33; no gap rule; a token restarts the count; a return counts as an arrival; a first arrival does not; under the lock: no `room_sid` comparison, no mark check, no age check; the hook in the join check removed.

## 9. Split, and what S3b must provide

| PR | Content | Lines, about | After |
|---|---|---|---|
| **S4a** | 028 and its tests | 100 | S3a |
| **S4b** | `eligibility.ts`, the three places, `logCode`, tests | 160 + 230 = 390 | S4a, S3b |
| **S4c** | attendance: INSERT, leave event, closing pass, tests | 90 + 220 = 310 | S4b |
| **S4d** | the loop, flag, wiring, hook, tests | 160 + 240 = 400 | S3b; not S4b or S4c |
| **S4e** | the app's words (section 10) | 70 + 130 = 200 | nothing (#194 is on `main`); before calls are switched on |

Alone, S4a and S4c change nothing for users, S4b leaves friend calls as they are, S4d does nothing while its flag is off. If S4d goes over 400, its config part becomes its own PR.

**For the S3b brief:**
1. `CallRow` as a union on `kind`, with `planned_end_at` and `talk_request_id`. `lockCall` reads the friendship only for `friend` and keeps its signature, also `live: true`. S4b changes the declared type to `FriendRow | null` (one line in `calls/`).
2. `callDeadline` never throws: practice = `planned_end_at`; unknown kind, `open` or a missing time = 0. `expireCall` then ends such a call.
3. `finishCall(..., cause)` exported, with `lost` as a possible value; `ended_at` always set for practice (the cap needs it); an UPDATE that hits no row is an error.
4. `prepareRoom` and `settleRoomProvisioning` proven with a practice row: S3b's tests must create a real room row with SID and nonce, because 027 now checks their form.
5. One shared test fixture for an accepted practice call with its request, usable from `rooms/` tests.

## 10. Answered by the human (D-302), and the words in the app
**Question 1:** the server ends the call after 30 seconds with only one person in it, whenever that happens. A call with nobody in it follows the same rule (orchestrator).
**Question 2:** yes, this loop may run in staging and production, after both reviews and one logged test with a real LiveKit. The sweep stays off (D-188).

| When | Text (X = the other person's handle) |
|---|---|
| own room connected, X has not been there yet | "Waiting for X…" (today "On a call with X", `callUi.ts:76`) |
| X was there and has been gone for 2 s | "X is not connected. Waiting…" |
| the call ends by itself after at least 20 s of such waiting | "X is not connected. The call ended." |
| any other end | as today: "The call ended." |

- **The 30 seconds are not named:** the server decides, the real wait is 30 to 36 s, and a countdown on the phone would be wrong. The 2 s hide the moment between a normal hang-up and its event.
- **Why 20 s, and not at once:** a block ends a call with the same reason `ended` (`safety/routes.ts:55-64`). If a short absence were enough, a block would read differently from a hang-up. The server never ends a lone call before 30 s, so 20 s always fits.
- **How the app knows:** from its own room, no server field. `room.remoteParticipants` is filled on connecting **without an event** for people already there (`CoreRoom.ts:997`), so read it once, then on `participantConnected` and `participantDisconnected`. A dropped person disappears there only when LiveKit gives them up (L).
- **Files** in `app/`: `calls/mediaTypes.ts` and `calls/sdkMediaRoom.ts` (is somebody there, and tell me on a change), `calls/liveKitMedia.ts` (`state()`), `calls/callTypes.ts` (a field in `MediaState` and in `CallSnapshot`, one `EndedReason`), `calls/CallController.ts` (`snapshot()`, `retire`, the two times),
  `calls/tokenProvider.ts` (403 `not_accepted` reads "The call ended."), `viewmodel/callUi.ts` (texts), and their tests.

## 11. Where the older design does not fit, and what is not verified
`practice-calls-design.md`:
1. Line 134, migration 3 (new inbox kinds for leave and finish): not needed. An older server would also treat such a row as a join (`join-check.ts:213`).
2. Lines 146 and 150, stage `rejoin`: does not exist in S1 (`talk.ts:19-24`).
3. Line 127, INSERT inside the join decision: against 026's checks (`026_talk_requests.sql:75-77`) it can remove an allowed person.
4. Line 127, closing rows when the clean-up succeeds: counts an outage as talking time. The cap replaces it, and `cleanRoom` stays as it is.
5. Line 151, `bothEmailConfirmed`: no table stores it. 028 adds it. It also does not mention abandoned calls.

**Not verified:**
- No code or test of this note was run, and S3b does not exist yet. My SQL probe covered the savepoint, the cap and the facts statement, in one session: no lock schedule was run.
- No phone and no network was measured. Section 4.3 is arithmetic from limits in the code; the SDK (`livekit-client` 2.26.3, the version in our lockfile) was read in another worktree's installed copy.
- (L) When LiveKit first lists a person, how long it still lists one who dropped, whether an empty list can be wrong for a moment (also right after a LiveKit restart), the order of join and leave events, and whether deleting a room sends a leave for everyone.
  **The logged test of D-302 must cover these:** two real participants, a cut connection, one person who never comes, a restarted LiveKit. A list that is wrongly empty for 30 s would end a good call.
- No text was tried on a phone. Line counts are estimates. The findings in section 6 were read in the review records; the sweep design itself (#128) was not.
