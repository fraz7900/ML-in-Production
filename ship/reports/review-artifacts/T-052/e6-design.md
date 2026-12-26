# T-052 E6: the job that erases what a deleted account contained (revision 3a)

**3a, by the orchestrator after the last check (Astra, `t052-e6-design-astra-r3.json`: F1 to F7 may be built; 426 open):** 426, 476 to 480 are settled in the text below, marked with their number. T4 is reviewed against the reproduction `astra-e6r3/check.mts` before S6 may land.

Design only. Read at `01803ec2` (migrations up to 041) and `5053212d`. "D" is the person who is gone, "L" the living one. TRIED = done in my own test
database, this round or before (section 9). READ = seen in the code. Everything else is a proposal. No backups in the first test (D-544, 42): all
about restoring is in `e6-restore-notes.md`. New since revision 2: the chat goes within 3 days (D-544, 40), from the first day.

## 1. In short
- **A chat that has ended is erased 48 to 72 hours later, for both sides,** whatever ended it for good: a block, a deletion, an unfriending, a
  closing by staff, a new account on the same phone. The rest of a deleted account is erased by day 30.
- 48 hours after the end nobody can report an old message or call any more, the same for every reason, a suspension too.
- One stored time, the **line**, decides both: what may still be reported and what may be erased. It never goes back.
- Before the first tester: 6 slices and one test by a third author. By day 27 after the first deletion: 11 more and a second test.

**What cannot hold as written in D-544, with my proposal**
1. "Reporting for 3 days" and "erased within 3 days" exclude each other: what can be reported must still be there. Proposal: **reporting 48 hours,
   erasing from hour 48, promise 72.** The 24 hours between are for a job that stood still.
2. "The person can still be reported" is true for the server, **not for today's app** (READ): "Report message" exists only in an open chat, "Report" only on a
   profile, and after a block or a deletion both are gone at once, for both people. So somebody can write something bad, block, and cannot be reported by the other
   person any more. That is so today; the erasing makes it final. The Block question can warn the one who blocks, not the one who is blocked. Section 11, question 45.

## 2. When a chat has ended
**For L:** `ended` = the earliest of these times. None of them = the chat is open.

| Reason | Time | Note |
|---|---|---|
| L or D blocks; later: unfriends | `friendships.removed_at` | unfriending has no route yet (T-027), it will use the same column |
| D deletes, staff close D, D registers anew on the same phone | `accounts.closed_at` of D | |
| D deletes while suspended or banned | `account_erasures.asked_at` | the row is not "closed" then |
| D is suspended or banned | new `accounts.barred_at` | today no start is stored (READ) |

- `barred_at` is set by a trigger when an account goes from active to suspended or banned. It stays when a suspension becomes a ban, and when a lift closes a
  deleted account. It is emptied only when the account is active again. A trigger, so that no way of barring can forget it (not tried).
- **Suspension lifted after four days:** `ended` is empty again; the chat is back and reporting with it (TRIED). That shows L that it was no block; D-523
  accepts this. A later suspension starts a new 48 hours.
- L's own suspension does not count for L.

**For good:** the same without `barred_at`, and for either of the two. Only this erases. It is never earlier than `ended`, so whatever is erased was
refused before. A suspension or ban alone erases nothing: the chats of somebody banned for ever stay until one of the two deletes or blocks.

**Does the time tell anything?** No more than the friends list, where D vanishes at that same moment. TRIED: seven reasons, all 204 at 47.9 hours and
404 at 48.1. One rest: L blocks D while D is suspended, and D is lifted soon after. Then L's 48 hours count from the block and reporting opens
again, although the block goes on (476): accepted, since the chat itself does not come back and nothing erased returns. F7 holds exactly this case.

## 3. The line (368)
A table with one row, `erase_line`. Once a minute: `line = the greater of itself and (clock - 48 h)`.
- Reports are refused, and chats are erased, where `ended < line`. Nobody compares with the clock. So a clock that is set back opens nothing again, a job
  that stands still delays both for every reason alike, and no safety margins are needed.
- **Clock set back:** the line stands (TRIED with 25 and 27 hours). If it is newer than clock - 24 h, the job erases nothing and says `erase_waits_for_clock`.
- **Clock jumps ahead, or the server was down for more than a day:** the line would move by more than 24 hours at once. It does not move by itself (TRIED), same
  word. A human looks at the clock and runs `erase go-on`. This also happens once at the first start, because the migration is older.
- A jump ahead of less than 24 hours moves the line at once and shortens the 48 hours by as much (478): accepted, written in the README (the machine's time comes from a time service); F7 tests both sides of the 24 hours.
- What stays: an end that was written while the clock was wrong keeps its wrong time; its chat is erased that much earlier or later. Requests, profile and calls use the same line.

## 4. Before the first tester: the chat
**The step**, only for pairs that ended for good before the line and have no `chat_erased_at`:
1. Delete messages by 500, one transaction each, 1 s budget, 250 ms for a lock, 20 ms pause.
2. When none is left: empty the four `opener_*` columns and set `friendships.chat_erased_at`, in one statement that counts again.

- **No pair key.** The end is permanent, and a message needs an open friendship under the key, so none can be added. Nobody waits for the deleting of messages. Only the last update holds the friendship row, for one statement and its commit; a block by L in that moment waits for it (477): the transaction has the 250 ms budget of the others and does nothing else; F7 tests a block before, during and after. The update of the friendship row is a new entry in the lock-site list.
- **Reports** (`POST /v1/reports`): the statement that reads the message also reads `ended` and the line. The same condition for `callId`. A report that has read its
  message keeps the copy, even if the message is erased before it commits: TRIED. With today's foreign key of `reports.message_id` that report fails;
  so the key goes. The id stays as a bare word. The migration first copies the text of any report without a copy, and stops if one is left.
- **Until the rest is built,** the other things of an ended pair (consents, calls, the bare friendship) lie there as today. Nobody is promised a time for them, except D: day 30.

**Deletion:** yes, the chats of D's pairs go by the same rule. One rule less, and no second time that could tell a block from a deletion.
**Loop:** one step at a time, one look a minute. A pair that fails goes to the end of the queue. Killed at any point, the next start sees what is left. Two
servers do the same work twice without harm (TRIED in revision 2).
**Switch** `ERASING=off|chats|all`, must be said in staging and production. The line moves in all three. `off` for the rehearsal; a human sets `chats` before the
first tester comes, and `all` after reading the dry run of the second part.
**Words in the log,** at most once a minute, no id, no count: `erase_failed`, `erase_waits_for_clock`, `erase_late` (a chat 60 hours after its end; an account 24
hours before its day), later `erase_waits_for_room`. **Command** `erase check`: due, late, waiting, oldest, hashes older than 25 h; exit 1 if something is late.
`erase dry-run` counts and changes nothing.
**Without the switch, a small cleaning:** the hash of the sign-in in `account_erasures` goes after 24 hours, invitation codes a day after their end.
**Statistics (432)** are samples of real rows. Off **before the first data**, because switching off later leaves the old samples (TRIED): `messages.text`; `accounts.handle`, `bio`; `reports.text`, `evidence_text`,
`note`, `bio`; the hashes in `sessions`, `invitations`, `account_erasures`, `accounts.install_hash` and `calls.accept_session_digest`.
The index on `lower(handle)` keeps samples of its own and needs its own switch: with only the column off, the names were still there (TRIED).

## 5. By day 27: the rest
An account is due at the earlier of `asked_at` and `closed_at`, plus 720 hours (TRIED for four kinds of closing). Work begins 48 hours before, measured by the line. No new table is needed.

1. **Profile step:** `lockAccountForStatus(D)`. Empties D's row, sets `used`, writes `profile_erased_at`. Depends on no room and no other person.
2. **Consents of a pair** that ended before the line, under `lockPairKeys(…, "exclusive")`: `consent_ops` by 500, `consent_writers` by 500, owners, consents, notice.
   Then on the friendship row itself (370): both confirmed values and revisions empty, generations and write stamps 0, `warmed_up_at` empty. TRIED: all checks hold.
3. **Friend calls of such a pair,** by 50, only those that are over, without clean-up, provisioning or a waiting webhook: participants, then calls. Refused
   to L before: `GET`, actions and token of a call give 404 once `ended < line`.
4. **Friend requests,** for everybody, whatever became of them: known until `expires_at` is before the line, 16 days after they were made. Then no list shows them, an action
   gives 404, and a pass deletes them. The same transaction first raises `used` for both.
5. **Last step** for D: the bare friendship rows go, then every table that the map marks "goes" is counted. Only at zero: `erased_at`.

**`used`** (356, unchanged): `no`, `answered`, `reached` on `accounts`, only ever raised. "Is this account unused?" asks the old question or the column.
**The bare friendship row** (who, since when, until when) stays between two living people after a block: staff need it for their question and for the report. It goes with the first deletion of the two.

**Staff are still asked (426).** Today a reader is asked first when a friendship or a block of their own is there. After the last step the friendship is gone. New third answer: *"What was between
you and these people may be erased, so we can't tell whether you knew them. Do you want to open it?"* Asked whenever the first question did not fire and at least one profile of a compared pair (reader and reporter, reader and reported) is
erased. No date is compared (426: after a clock was corrected, two former friends seemed never to have lived at the same time, and the question fell away). It asks too often rather than too rarely, stores nothing, and looks at no block against
the reader, so it cannot tell of one. The same function lets the report say "not stored any more" instead of "were not friends". It must be in before the last step.
**A reported call:** the report gets a copy of its four facts (kind, when, answered, who called), as a message does today, before calls are erased.

**A room whose call is gone (360).** `call_refs` holds the bare id of every call; it is a random number without a person. It stays for ever, so nothing can run out while work is
pending. Webhook and sweep read call and id in one statement. Known id, no call = the room must go: they close it by name, and the inbox row stays pending until
LiveKit no longer lists the room. A room that never settles holds back its call, its participants and the bare friendship; `erased_at` stays empty, word `erase_waits_for_room`,
way out: the operator's recovery in the README.
**No waiting, no crash (359, 433).** Every route that needs an OPEN friendship (chat, consent, calls to make or answer) looks first, without a key, whether the pair is open, and gives 404 if not. Not these (479): reporting a person, blocking, reports of a message or call within the 48 hours (F2), reading call history (T2's own rule); tested at 47 and 49 hours. That includes `lockOffKeys` and both old
consent PUTs, which today take the exclusive key without looking. After a wait a missing row is 404: every `row!` there is checked.

**Before practice calls are switched on (434),** not now (D-539): a talk request and its call are known for 48 hours after the end, for everybody. The key of a request holds for 48 hours after it was
made, in both places that look it up. An older key in the way is emptied and the new request stored in one transaction under the talk key; the guard of 026 gets exactly this
exception (TRIED: 47 hours refused, 49 allowed, the same key works again). The contract says 48 hours. The three good calls get a count of their own.

## 6. Every table and column
28 tables, 207 columns at 041. 042 adds a table and two columns.

| Table, columns | What happens | When, why |
|---|---|---|
| `messages` | go, both sides | 48 to 72 h after the end |
| `friendships`: `opener_*` (040) | emptied | with the messages |
| `friendships`: consent columns, `warmed_up_at` | emptied or 0 | consent step |
| `friendships`: ids, `since`, `removed_at`, `chat_erased_at` | go | last step of a deletion |
| `accounts`: `interests`, `languages`, `bio` (040), `quiet_hours`, `client_version`, `email_confirmed_at`, `terms_version` | emptied | profile step |
| `accounts`: `declared_adult`, `age_assurance`, `receive_calls`, `practice_requests`, `call_settings_revision`, `profile_set` | one fixed value for all | profile step; they cannot be empty |
| `accounts`: `id`, `lock_seq`, `line_id`, `status`, `created_at`, `closed_at`, `handle`, `used`, `barred_at` | stay | the shell |
| `accounts`: `suspended_until`, `status_reason`, `install_hash` | stay while a bar runs | the lift empties them. `install_id` is always empty |
| `sessions` | gone since the closing | counted again |
| `consent_ops`, `consent_writers`, `consent_owners`, `consents`, `pair_notice` | go, both sides | consent step |
| `friend_requests` | go, for everybody | 16 days after they were made |
| `calls`, `call_participants` | go, both sides | call step |
| `call_attendance`, `talk_requests` | go | empty in the first test; before practice calls |
| `call_refs` | stays | a bare number (360) |
| `room_cleanup`, `room_provisioning`, `livekit_inbox` | not touched | never by a clock (D-001); finished inbox rows go as today |
| `reports`, with `bio` (040) and the copies | own clock | only the foreign key of `message_id` goes |
| `blocks`, `call_kind_restrictions`, `staff_log` (with `empty_bio`, 041) | stay | no name, no text of the person in them |
| `account_erasures`: hash and its end / the rest | emptied after 24 h / stays | |
| `invitations`, with `after_account_id` (039) | go with their use, else a day after their end | |
| `erase_line`, `call_kind_switches`, `consent_era`, `schema_migrations`, `livekit_sweep_cursor` | stay | nothing about a person |

**The database proves it itself:** checks on `profile_erased_at` (the emptied columns are empty) and `erased_at` (only with `profile_erased_at`).
**New kinds of content cannot escape:** `safety/erase/map.ts` gives every table and column one word and a reason. A test compares it with a fresh database in both directions: a new table, column
or foreign key without a word is red, and so is a text column that keeps statistics.
**Files outside the database, later:** the step that erases a row writes the file's random name and a batch number, no person, into a table "still to delete". A worker deletes the file, asks the
store whether it is gone, then removes the line. An account is not finished while a line of its batch is left.

| Other copy | What is true | What to do |
|---|---|---|
| Backups, replicas | none in the first test | everybody is told before joining |
| Freed pages, the database's own log of changes | old bytes stay until overwritten | disk encrypted, no archive; no promise |
| Error log of the database | prints refused rows | `log_parameter_max_length = 0`, short life |
| Redis; L's phone | counters, at most an hour; only the sign-in (READ) | promise nothing about screenshots |

## 7. The true sentences (41 a, 375)
Before deleting, all at once:
1. "Your profile disappears at once and you are signed out. Your friends are not told, and your chats disappear for them too."
2. "Within 3 days we erase your chats, for both sides. Within 30 days we erase your profile, your requests and your calls. If a call was not closed properly, the record that it took place can stay longer, without anything that was said."
3. "Your name stays taken, so that nobody can pass for you. We also keep the dates of your account, who blocked whom, and what our team decided about your account."
4. "Reports by you or about you stay for a limited time, with a copy of the message or the bio they are about. A report that we have to keep as evidence can stay longer, without a fixed end. A suspension or ban stays."
5. "This can't be undone. We can't bring the account back." and, as today, "To come back later you may need a new invitation code."

Afterwards: "Your account is deleted. Your chats are erased within 3 days, your profile, requests and calls by [date]. If a call was not closed properly, the record that it took place can stay longer." (480)
In the Block question: "Your chat disappears for both of you and is erased within 3 days. If you want to report a message, do that first."
By the orchestrator: the comment in `shared/src/deletion.ts` still says "the handle for a while" and "encrypted backups"; both are not true now; it also names the exception of the calls (480) and the four facts of a reported call.

## 8. Slices and tests
At most about 400 lines each. Migrations take the next free number at merge, beginning with 042.

**Before the first outside tester**

| | Builder A | Lines | | Builder B | Lines |
|---|---|---|---|---|---|
| **F1** | 042: `barred_at` with trigger, line, `chat_erased_at`, key of `reports`, indexes, statistics off; the one function for `ended` | 270 | **F4** | hashes after 24 h, expired codes | 200 |
| **F3** | the line and the chat step | 220 | **F5** | the sentences of section 7 in the app | 150 |
| **F6** | loop, switch, words, dry run, check, go-on, README | 330 | **F2** | after F1: reports refuse by the line, messages and calls | 200 |

**F7, third author** (300, can begin after F1): the same story with a block, a deletion, a new account, a suspension, a lift after four days, a deletion while suspended; clock back and ahead; a job that
stood still; a report during a step. All answers to L are compared at 47, 49 and 73 hours. **F2 and F7 must be green before `chats`.** F4 and F5 need nothing from the others.

**By day 27 after the first deletion** (a new account on the same phone counts as one)

| | Builder A | Lines | | Builder B | Lines |
|---|---|---|---|---|---|
| **S1** | map, "everything is named" | 250 | **T1** | 404 without a key, 404 after a wait (359, 433) | 250 |
| **S2** | migration (`used`, two times with checks, four call facts in reports), profile step | 330 | **T2** | friend calls refused by the line; report copies the four facts | 230 |
| **S3** | friend requests end after 16 days, `used` | 320 | **T3** | rooms without a call (360) | 300 |
| **S4** | consent step (needs T1) | 280 | **T4** | staff: third answer, "not stored any more" (426) | 220 |
| **S5** | friend calls by 50 (needs T2, T3) | 300 | **T5** | marks in every column; stop at every statement | 330 |
| **S6** | last step, `all` (needs T4 and everything) | 300 | | | |

**S7, third author** (2 x 350): a model of 12 people with random acts and clock steps, written from sections 2 to 6 and not from the map. After every COMMIT: what must stay is unchanged, nothing forbidden is written. And two worlds on days 1, 3, 15, 17, 27, 28 and 30.
**435:** nothing is destroyed before its protection is in. The first part destroys only messages and the opener, which no staff question needs. The second part does nothing until `all`, and S6 lands last.
**Deliberate faults that must turn a test red:** clock instead of line; `barred_at` counted as "for good"; `barred_at` emptied by a lift that closes; by line of accounts instead of by id; a report's copy changed; finished without counting; a pending room forgotten.
**P1, before practice calls** (350): section 5, 434.

## 9. Measured and tried
This round (own database, dropped after each run; three complete runs, three broken off by mistakes in my script): seven reasons; suspension lifted; five clock steps; which chats are due (a barred one never); a report in flight with and without the key; the emptied friendship row; due times; five staff cases; the key of a talk request; statistics before and after the first data, with and without the index.
From revision 2 (1 CPU, shared): 500 messages 7 to 121 ms without the key of `reports`, 269 with it; 100,000 messages 8.8 s in 241 steps, living requests 95 % under 21 ms (13 when quiet); 20,000 `consent_ops` by 500, longest step 38 ms; 1,000 calls by 50, longest 32 ms.
Missing indexes: `calls (friendship_id)` where not empty, `friendships (account_a)`, `(account_b)`, friendships with `removed_at` and no `chat_erased_at`, accounts not yet erased.

## 10. Findings

| Finding | Settled how | Where |
|---|---|---|
| 356 to 359, 361, 362, 365, 369, 371 to 374 | settled in round 2. Changed since: reporting ends 48 h after the end (371); the journal of 362 and 365 is out | 4, 5 |
| 360 | ids stay for ever; the inbox row stays pending until LiveKit has no such room | 5, T3 |
| 368 | one stored line that never goes back | 3, F1, F3 |
| 370 | consent facts on the friendship row are emptied for every ended pair | 5, S4 |
| 375 | true sentences, bio copies named, no backups | 7, F5 |
| 426 | third answer, nothing stored, before the last step | 5, T4 |
| 432 | all texts, names and hashes, also the index, before the first data | 4, F1 |
| 433 | looks first, then takes the key; both old PUTs | 5, T1 |
| 434 | 48 hours in both places, replaced in one transaction | 5, P1 |
| 435 | order of the slices and the three-way switch | 8 |
| 363, 364, 366, 367, 427 to 431, 436, 437 | moved | `e6-restore-notes.md` |

## 11. For the user
40 to 42 are decided. One consequence needs an answer; the job itself is the same for both:

**45. Somebody writes something bad and then blocks the other person, or deletes the account. The chat and the profile disappear for both at once, so in today's app the other person has no place left to report it. After
3 days the message is erased for good. Should the app get such a place?**
(a) (recommended) Yes: for 2 days after a chat has ended, "Report somebody whose chat is gone" shows the last messages of that chat, only for reporting. After that the person can be reported without the messages.
It looks the same for a block, a deletion and a suspension. It is a new screen and a new route, a task of its own; the first test can begin without it if the instructions name an address for such cases.
(b) No. Whoever wants to report must do it while the chat is open. Simpler, but a person who blocks first cannot be reported in the app.
In both, our server takes a report of an old message for 2 days, not 3, because the message must be gone on the third.

**Not asked, but to know:** the chats of somebody banned for ever are not erased by this; a rule can come later. Releasing names (39) is asked before the first name would be due.

## 12. Not sure
- The trigger for `barred_at` and closing a room by name at LiveKit were not tried. The second rests on "a call id is never used twice".
- That nothing new is written between two people after the end: I found no exception in the code; F7 and S7 have to prove it.
- A server that is down for more than a day breaks the 3 days, and only a human can go on. For twenty testers I think that is right; the alternative erases by a clock that nobody has looked at.
- The third answer will be asked often once many accounts are erased. If it becomes noise, staff will click it away.
- F6 and S2 are the tightest slices. If F6 grows, the README part and `dry-run` become a slice of their own.
