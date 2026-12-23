# T-041 S4: `rooms/` learns the kind of a call, and a call that nobody uses ends

Checked against `4e98401d` (#197), S3a at `3208f1f2` (#205, in review) and the contract on `main` (`packages/shared/src/talk.ts`). S3b is not
built: section 9 lists what S4 needs from it. Paths are under `projects/yaarian/services/backend/src/`; `calls:` means `calls/routes.ts`.
(P) = rests on PostgreSQL, (L) = rests on LiveKit, neither run by me. (P-ok) = I ran the SQL on the project's Postgres in one rolled-back transaction.

## 1. Recommendation
1. Token and join check ask **one function**, `roomDecision`, which picks the facts by `call.kind` and calls `callEligibility`.
2. **A small loop asks LiveKit** who is in the room of each accepted call. After 120 s of unbroken answers "fewer than two people" it ends the
   call through `finishCall`. An error, a doubt or a restart of the server starts the 120 s again. It holds for friend and practice calls.
3. **Attendance** is written for practice calls only: an allowed join opens a row, LiveKit's leave event closes it. No new inbox kind, no
   migration for it. The loop does not depend on attendance, and attendance does not depend on the loop.
4. Four PRs, the first one only `accounts.email_confirmed_at` (028). The loop is off by a flag and refused in staging and production until the
   human answers question 2.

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
- `friend`: exactly today's facts (`warmedProjection`, `relationship`, participant, state). `callEligibility` hands them to the same
  `roomTokenEligibility` (`talk.ts:343-354`), so reasons, order and replies do not change.
- `practice`: one statement reads all database facts (P-ok): switch, block, both statuses, restriction still running, both adult, both emails confirmed,
  the bound `accepted` request with the same kind, requester and recipient, state, `planned_end_at` missing or passed. It runs **after** the last lock wait.
- `open`, an unknown kind, or a friend call without its friendship row: no facts are read and the answer is a refusal. The switch has no default branch
  that allows. For `open` and unknown kinds `expireCall` has already ended the call (deadline 0, S3b), so its room is closed too.
- There is no `rejoin` stage: S1 folds it into `join` (`talk.ts:19-24`). Every `participant_joined` gets the full check, the tenth one too.

**Replies.** Friend: unchanged. Practice: every refusal by `roomDecision` is 403 `not_accepted`, the word an ended call gives, so it does not say who or why.
The exact reason goes to the log as a fixed code: an optional `logCode` on `HttpError` (`http.ts`), used at `app.ts:128-129` and allowed in `logging.ts`.

**Email (a).** `028_email_confirmed_at.sql`: `ALTER TABLE accounts ADD COLUMN email_confirmed_at timestamptz;`, nullable, no default, no backfill, with a
comment: a time, never an address, never sent or logged. **No server code writes it before the email task**; a test scans `src` for a writer. While it
is NULL for either person, every practice token and join is refused (`email_not_confirmed`); test S4b-3 proves it for each of the two people. Friend calls
do not read it. **If it goes back to NULL during a running practice call:** the next token or join is refused. Two connected people keep talking until the
planned end (30 minutes by default, 60 at most), because S1's list of what must end a live call (`talk.ts:362-364`) does not name email. If one of them
drops, the rejoin is refused and section 4 ends the call. Whoever writes the first "unconfirm" must decide whether it ends live calls, with S5's helper.

## 3. Attendance (`call_attendance`)

| Writer | When | Statement |
|---|---|---|
| join check, `join-check.ts:135-138` | a join is **allowed** and the kind is `practice`; in the decision's transaction, after `completeRow` | `INSERT ... ON CONFLICT (call_id, participant_sid) DO NOTHING`, time = database clock |
| webhook, a new branch beside `webhook.ts:76` | `participant_left` | one `UPDATE` by call, room SID and participant SID `WHERE left_at IS NULL`, source `event` |
| last step of the maintenance pass (`app.ts:222`), database only | a call ended more than 60 s ago and a row is still open | `left_at` = the call's end, source `unknown`, which never counts |

- **The INSERT must not throw an allowed person out.** 026 checks the form of the SIDs, so a plain INSERT could fail, roll the decision back, and
  the fail-closed path would remove somebody who may stay. So it runs in a SAVEPOINT; on an error: roll back to it, log one fixed code, keep "allowed" (P-ok).
- **The leaving time is capped at the call's end:** `left_at = GREATEST(joined_at, LEAST(clock_timestamp(), COALESCE(ended_at, 'infinity')))` (P-ok).
  Without the cap an outage after hang-up would count as talking time.
- A leave never goes to the inbox and never removes anybody. If the database fails, the reply is 503 and LiveKit tries again, about 5 times in
  15 s (measured, `docs/join-check.md`, implementation notes 1g-ii).

| Event | Result |
|---|---|
| duplicate join or leave | no second row; the first leave wins |
| late join, call already ended | denied as today, no row |
| late leave | up to about 15 s too much, never past the call's end |
| leave before its join | the leave finds nothing; the later join opens a row that ends as `unknown` |
| missing join; missing leave | no row; `unknown`. Neither counts |
| old room generation | its join is denied today (`join-check.ts:124-126`), no row; its leave closes only the row of that room and connection |

`reconciled` keeps its meaning in 026 and gets no writer yet. Add one only if the later audit shows that many leaves are lost. `room_finished` and
`participant_connection_aborted` are still answered 204 and ignored.
**Friend calls get no rows:** it would be new data about who talked for how long, and nothing uses it.
**How long rows are kept: nothing decides it yet, and no code deletes them** (`calls` rows are never deleted either). Decide it before practice calls are switched on.

## 4. Abandoned calls

| | LiveKit events | the 1 s maintenance pass, database only | **asking LiveKit (own loop)** |
|---|---|---|---|
| nobody ever joined | no event comes; silence can also be a lost webhook | same silence | a positive answer: nobody is there |
| missed webhook, or a local stack that sends none | could end a call in which people talk | same | no effect |
| LiveKit unreachable | looks like silence | same | seen as an error: nothing ends |
| cost | none | none | one ListRooms per pass, one ListParticipants per call |

**Recommended: asking LiveKit.** Only it can tell "nobody is there" from "I do not know". The questions must not run in the maintenance pass (`app.ts:215-223`):
one slow answer would delay ring expiry.

**The loop** (`rooms/occupancy.ts`, started beside `startSweep`, `app.ts:228-230`; one pass at a time, every 10 s):
1. Read all accepted calls with their facts: room SID, room nonce, pending provisioning nonce, `latest_token_exp_at`. Plain read.
2. One `media.rooms(ids)`. If it fails, forget all counts; the pass is over.
3. For each call, four at a time and with no database connection held, `media.participants(id)`. Count distinct identities.
   - **Restart this call's count:** two or more people; an error; two rooms with one name; people listed in a room that ListRooms did not show; any changed fact.
   - **Short look:** fewer than two people, in a present or an absent room.
4. When the short looks reach 120 s, end the call at once (section 5). Ends run one after another.

**"Without a break":** first to last short look at least 120 s, and never more than 25 s between two of them, or the count restarts. That is normally
**13 looks, 10 s apart, and never fewer than 6**. Counts live in memory, on the monotonic clock. M1 runs one instance.

**When the 120 s start:** at the first short look after the LAST of: accept, room created or repaired, a token issued to either person, an allowed join, a LiveKit
error, a server start. A phone that asks for its token late therefore gets a full 120 s from that token. The app gives itself at most 10 s for the token, 10 s to connect and
8 s to publish (`tokenProvider.ts:5`, `liveKitSignaling.ts:5`, F-T-039-185), and a person counts from connecting, not from publishing. So 120 s is
more than four times what the app allows itself. It is also longer than any unused earlier token can live (60 s, plus the 59 s measured in D-004), and it keeps
a dead battery from blocking two people much longer than two minutes. An end comes 120 to about 130 s after the start, later when LiveKit is slow.

| Case | Server | What people see |
|---|---|---|
| nobody ever joined | ends after the wait | the app reads "ended" when it opens again; both can call and be called |
| one joined, the other never did | ends after the wait | question 1 |
| both left | hang-up: ends at once, as today. Both vanished: the wait starts when LiveKit's list drops them (L) | "The call ended."; as in the first row |
| short drop and rejoin | two people seen, or an allowed join: the count restarts. Nothing ends | nothing. Today the app itself ends the call on a full drop (D-280, `CallController.ts`, `failLocally`) |
| missed webhook | no effect on this decision | nothing |
| LiveKit unreachable | the loop ends nothing; the full wait starts after it answers again. At the deadline `expireCall` ends the call as today; clean-up and provisioning records stay until reconciled (D-001) | connected audio goes on (D-004) |
| server restart | the full wait starts again | nothing |
| room never created (uncertain create) | LiveKit answers "no such room": ends. The provisioning record is not touched; the clean-up handles it as after a hang-up | "ended" |

**It cannot end a talk:** two people who are both in LiveKit's answer restart the count, and only time without them adds up. **What is left:** between the last look and the
commit (normally milliseconds, at most 5 s) somebody could reconnect with a token that LiveKit refreshed. An allowed join clears the count under the same call lock,
so this needs a join whose event is lost or still waiting. That person reads that the call ended. Within those 5 s two people could have begun to speak again.

The end is `finishCall(..., "ended", "lost")`, so S0-12 of S3a needs no exception. Friend rows keep `end_kind` NULL (S3 note). The wire reason stays `ended`.
**Known limits.** An app that keeps asking for tokens without joining keeps the call alive until its deadline; the other person can hang up or block.
With thousands of live calls a pass can take longer than 25 s; then nothing is ended, and the deadline remains. Look at it again together with the limit in D-292.

## 5. Locks

| Path | Locks, in order | Can it deadlock? |
|---|---|---|
| token, join check | as today; the practice facts are plain reads after the last wait | no new lock |
| attendance INSERT | under the join decision's locks: key-share on `call_refs` and `accounts` (foreign keys) | no transaction locks these rows in a conflicting mode (`calls:53-57`, 022). It is never in a transaction that wrote `calls.state`: an ended call is not "allowed" |
| leave UPDATE, closing pass | only the attendance rows, one statement, own transaction; `calls` is a plain read | they wait for nothing else, so no cycle (P) |
| loop, asking | none, and no connection | - |
| loop, ending | `lockCall(db, id, undefined, true)`: account keys shared, pair key shared, call row FOR UPDATE; then `room_cleanup` in `finishCall` | the same order as a hang-up |
| 028 | ACCESS EXCLUSIVE on `accounts`, its only table | waits for running transactions, holds nothing they need |

- **S3a's rule holds:** the loop writes `calls.state` in `finishCall` and after that touches only this call's `room_cleanup` row. Whoever holds that row
  (`cleanRoom`, `media.ts:246-249`) holds the call row too, so the loop met it before the write. One call per transaction, never many.
- `lock_timeout` is 2 s in the ending transaction (`cleanRoom` can hold a call row across several LiveKit requests); on a timeout the next pass tries again.
- **After the last wait**, one statement reads the facts of step 1 again. The call ends only if they are unchanged, the count is still there, the state is
  `accepted` and the last look is at most 5 s old. No LiveKit request runs under these locks.
- `join-check.ts:135` clears the count (`services.occupancy?.joined(id)`) while it holds the call row; the loop looks at the count while it holds the same row.
  So one of them always sees the other. If that join then rolls back, the count only restarts.

## 6. The open findings of the sweep (D-179, D-188) and this loop

| Findings | About | Does it apply to the loop? |
|---|---|---|
| 2003 | one LiveKit error removes a person who may stay | **No.** An error ends nothing and removes nobody; it restarts the wait |
| 2132 | a failed removal is kept only in memory | **No.** It removes nobody. Its memory holds only counts, and losing them means waiting longer |
| 2024, 2204 | paging or queue order misses rooms | **No paging:** every pass asks about every accepted call. The price is the limit on size in section 4 |
| 2025, 2206, 2244 | a promised upper time does not hold with slow answers | **Yes, and so none is promised.** 120 s is a minimum. Slow answers make it later, never earlier |
| 2241, 2261 | which clock decides, and what if the facts changed meanwhile | **Yes. Answered in section 5:** facts compared after the last wait, last look at most 5 s old, else no end |
| 2242 | one failed shared request skips a suspended person | **Partly.** A failed ListRooms skips the pass. That only delays an end; suspended people are S5's and the join check's work |
| 2243 | refusing `swp_` event ids drops joins | **No.** The loop makes and reads no events |
| 2245 | more database connections than planned | **Yes. Answered:** at most one of the three maintenance connections at a time, none while asking; test S4d-8 |

## 7. Old server, new tables, rollback
- **028:** an older server ignores the column; no down migration. **Attendance:** it writes none; rows left open become `unknown` later and never count.
- **The loop** keeps nothing in the database. With the flag off, or on an older server, calls end at their deadline again.
- **An older server with a practice row** (possible only after S6): no token, and every join is removed. Before a rollback past S4b: the drain of the S3 note, section 5.
- **Flag** `CALL_OCCUPANCY_ENABLED`, default off, refused in staging and production like the sweep (`config.ts:88-90`) until question 2 is answered yes.

## 8. Tests, red first, and mutants
No sleeps: time is an argument of the pass, LiveKit is the existing stub (`test-room-media.ts`), races use `PairLockScenario`.

**S4a:** (1) upgrade: old accounts and a newly registered one have NULL, no default; (2) no reply shows the time (pattern `account-created-at-privacy.test.ts`); (3) the writer scan, with a planted writer that it finds.
**S4b, new `rooms-kind.test.ts`:** (1) practice: caller and accepting session get a token, both joins stay; (2) every practice fact wrong, one at a time: no token,
join removed, same status and body for every reason, exact code in the log; (3) `email_confirmed_at` NULL for the caller, then for the callee: refused; both set: allowed;
set back to NULL: rejoin refused; (4) `open` and an unknown kind (from a stubbed row, the table refuses it): no token, join removed; (5) a block or switch-off that commits while the mint waits for its lock wins.
**S4c, new `attendance.test.ts`:** (1) **a participant SID that 026 refuses: the join stays allowed, nobody is removed, no row, one warning**; (2) **hang-up, then a leave an hour later: `left_at` equals the call's end**;
(3) each row of the event table in section 3; (4) a friend call writes no row; (5) a leave completes while another session holds the call row.
**S4d, new `occupancy.test.ts`:** (1) nobody, for friend and practice: alive at 119 s, ended at 120 s, clean-up queued, both people free; (2) one person alone, same; (3) two people for an hour: never;
(4) an error, a second room of that name, a gap of 26 s, a new token, a repaired room, an allowed join: each restarts the wait; (5) LiveKit down until the deadline: ended by `expireCall`, records kept;
(6) a new loop object (restart) starts from zero; (7) parked behind the call lock: a token issued, a join allowed, a hang-up, or 6 s pass: the loop does not end the call; (8) at most one connection, none while asking; no LiveKit request while a lock is held; (9) staging and production refuse the flag; (10) an uncertain create: ended, its record kept.

Unchanged and green: `rooms-s4*`, `join-*`, `admission*`, `webhook-*`, `sweep*`, `room-generation`, `stale-room`, `accept-marker`, `lock-sites.*`, `pr105-*` to `pr162-*`, and those of S3a and S3b.

**Mutants, each must turn a test red:** practice facts sent as friend facts; unknown kind allowed; one email instead of both; restriction without its end time; facts read before the
lock; no savepoint; no cap; rows for friend calls; leave matched without the room SID; error counted as empty; `< 2` changed to `< 1` and to `<= 2`; no gap rule; no fact comparison under the lock; no count check under the lock; no age check; the hook in the join check removed.

## 9. Split, and what S3b must provide

| PR | Content | Lines, about | After |
|---|---|---|---|
| **S4a** | 028 and its tests | 100 | S3a |
| **S4b** | `eligibility.ts`, the three places, `logCode`, tests | 160 + 230 = 390 | S4a, S3b |
| **S4c** | attendance: INSERT, leave event, closing pass, tests | 90 + 220 = 310 | S4b |
| **S4d** | the loop, flag, wiring, hook, tests | 160 + 240 = 400 | S3b; not S4b or S4c |

Alone, S4a and S4c change nothing for users, S4b leaves friend calls as they are, S4d does nothing while its flag is off. If S4d goes over 400, its config part becomes its own PR.

**For the S3b brief:**
1. `CallRow` as a union on `kind`, with `planned_end_at` and `talk_request_id`. `lockCall` reads the friendship only for `friend` and keeps its signature, also `live: true`. S4b changes the declared type to `FriendRow | null` (one line in `calls/`).
2. `callDeadline` never throws: practice = `planned_end_at`; unknown kind, `open` or a missing time = 0. `expireCall` then ends such a call.
3. `finishCall(..., cause)` exported, with `lost` as a possible value; `ended_at` always set for practice (the cap needs it); an UPDATE that hits no row is an error.
4. `prepareRoom` and `settleRoomProvisioning` proven with a practice row: S3b's tests must create a real room row with SID and nonce, because 027 now checks their form.
5. One shared test fixture for an accepted practice call with its request, usable from `rooms/` tests.

## 10. Questions for the human
**Question 1. Two people accepted a call, but only one is in it. What should happen?** The missing person's phone may be off. Until the call ends, neither can be called by anybody else.
Today the waiting person's screen says "On a call with ..." although nobody is there (`callUi.ts:76` looks only at their own sound), and at the end "The call ended." or "The call lost its connection.", whichever arrives first.
- (a) **Recommended:** the server ends the call after 2 minutes alone. A small app change follows before calls are switched on: "Waiting for ..." while alone, then "... is not connected. The call ended."
- (b) The same after 5 minutes: more patience, and both people are blocked longer.
- (c) Only end a call with nobody in it. The waiting person can stay until the limit (friend call 120 minutes, practice call 30), and the missing person stays blocked as long.

**Question 2. May the server's new "is anybody in this call?" loop run for real users (staging and production)?** D-188 keeps another loop that talks to LiveKit, the sweep, switched off there because of open findings.
The difference: the sweep decides who may stay, removes people and repairs rooms, so a mistake throws somebody out of a good call. This loop only counts people, removes nobody, and ends a call only after two minutes of clear answers that fewer than two are in it.
- (a) **Recommended:** yes, for this loop only, after S4d has passed both reviews and one test against a real LiveKit (section 11). The sweep stays off.
- (b) No. Then an abandoned call still ends when somebody hangs up or blocks, at its limit, or, for friend calls, when one of the two rings the other again (`calls:436-446`). It can block both for up to 120 minutes, so point 5 of D-292 stays open and calls should not be switched on.

## 11. Where the older design does not fit, and what is not verified
`practice-calls-design.md`:
1. Line 134, migration 3 (new inbox kinds for leave and finish): not needed. An older server would also treat such a row as a join (`join-check.ts:213`).
2. Lines 146 and 150, stage `rejoin`: does not exist in S1 (`talk.ts:19-24`).
3. Line 127, INSERT inside the join decision: against 026's checks (`026_talk_requests.sql:75-77`) it can remove an allowed person.
4. Line 127, closing rows when the clean-up succeeds: counts an outage as talking time. The cap replaces it, and `cleanRoom` stays as it is.
5. Line 151, `bothEmailConfirmed`: no table stores it. 028 adds it.
6. It does not mention abandoned calls. D-292 point 5 says "empty"; one person alone blocks two people just the same.

**Not verified:**
- No code or test of this note was run, and S3b does not exist yet. My SQL probe covered the savepoint, the cap and the facts statement, in one session: no lock schedule was run.
- (L) How long LiveKit still lists a person who dropped, whether an empty list can be wrong for a moment (also right after LiveKit restarts), the order of join and leave events, and whether deleting a room sends a leave for everyone. **Before the loop is switched on anywhere real: one test with two real participants, a cut connection and a restarted LiveKit.**
- The app's 8 s publish limit is on branch `agent/T-039-s2-media-room`, not on `main`. Which end text a person reads first was not tried on a phone.
- Line counts are estimates. The findings in section 6 were read in the review records; the sweep design itself (#128) was not.
