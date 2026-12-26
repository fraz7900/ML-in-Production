# T-052 E6: the job that erases what a deleted account contained

Design only, read and tried at `ea314bd8`. "D" is the deleted account, "L" any living person.
MEASURED = tried in my own test database (section 7). READ = seen in the code. Everything else is a proposal.

## 1. In short

- The job works on **one account id at a time, never on a line**: a line can have a living successor.
- It goes from pair to pair (D and one other person), in steps of at most 500 rows, each its own short transaction.
- It **starts on day 28**, so that everything is gone **by** day 30, as the answer to D promised. A job that starts on
  day 30 is late by definition, and nobody could be warned in time.
- At the end it counts, under D's exclusive key, what is left. Only at zero does it write `accounts.erased_at`.
- What stays is a shell: id, line, times, a bar if there is one, and the name for a while (question 1).
- So that nobody learns anything from day 28, reads get **one rule for everybody: with somebody who is no longer there
  for you, the server answers only about the last 28 days** (section 4). Without it the job tells people who blocked them.
- A restore needs a **list of deletions kept outside the database**. It must exist from the first outside tester on,
  earlier than the job itself.

## 2. When an account is due

`start = (account_erasures.due_at, or else closed_at + 30 days) - 2 days`, and `erased_at` is empty.

| Case | Clock |
|---|---|
| Deleted by the person, or closed for them by staff (K3c, writes a row of 038) | `due_at` |
| Replaced by the same phone, no erasure row | `closed_at + 30 days` |
| Deleted while suspended or banned (status stays) | `due_at`, although not `closed` |
| The same, lifted later | still `due_at`. **Not** `closed_at + 30 days`: the lift sets `closed_at` new and would move the promise |
| An erasure row, but the account is active | must not exist: nothing is erased, fixed word `erase_not_closed` |

Closed accounts never become active again (D-509), so nothing new is written into what the job erases. Only two things can
still arrive for D: a report about D and a block of D. Both point to the shell, and the shell stays.

**No new row in `account_erasures` for replaced accounts:** staff read "deleted by the person" from that table (K3a, `lift`).

## 3. Every table and column

"Pair" = step for D and one other person. "Day 28" = the start above. 28 tables, 200 columns today.

| Table, columns | What happens | When, why |
|---|---|---|
| `messages` (all) | goes, both sides | day 28, pair. The friendship can never come back |
| `consents`, `consent_ops`, `consent_writers`, `consent_owners`, `pair_notice` (all) | go | day 28, pair |
| `friendships` (all) | goes | day 28, pair, as the last row of the pair |
| `calls`, `call_participants`, `call_attendance` (all) | go, both sides | day 28, pair, only calls that are over and whose room is settled |
| `call_refs.id` | goes with the call, unless a report names it | an id without a person; the report's reference needs it |
| `talk_requests` (all) | go | day 28, after their call. Those without a call are gone after 24 to 48 hours anyway |
| `friend_requests` (all) | go, both directions | day 28 |
| `room_cleanup`, `room_provisioning` (all) | **stay until settled** | never by a clock (D-001). The call waits for them, everything else of D goes |
| `livekit_inbox` (all) | not touched | done rows go after 1 hour. A pending row for the call makes the call wait |
| `sessions` (all) | gone since the deletion | counted again at the end |
| `reports`: all columns | stay | own clock. Only the foreign key of `message_id` goes; the bare id and the copied text stay |
| `blocks` (both columns) | stay, then go | when neither side can come back to the other (below) |
| `call_kind_restrictions` (all) | stay, then go | as blocks; one whose end has passed goes on day 28 |
| `staff_log` (all) | stays | never touched (D-498) |
| `invitations` (`code_hash`, times; from 039 the closed account it is linked to) | not touched | goes with its use or its end |
| `account_erasures`: `account_id`, `asked_at`, `due_at` | stay | proof of the deletion; `lift` needs the row as long as a bar runs |
| `account_erasures`: `sign_in_hash`, `sign_in_kept_until` | emptied | after 24 hours, by the job |
| `accounts`: `id`, `lock_seq`, `line_id`, `status`, `created_at`, `closed_at` | stay | shell; `lock_seq` is the lock key |
| `accounts`: `suspended_until`, `status_reason`, `install_hash` | stay while a bar runs | the lift itself empties them (`closeRow`), so the job need not come back |
| `accounts`: `profile_set` | stays | says only "was used"; the limit of 3 accounts in 30 days counts it |
| `accounts`: `handle` | stays, then `closed.<id>` | question 1 |
| `accounts`: `interests`, `languages`, `quiet_hours`, `client_version`, `email_confirmed_at`, `terms_version` | emptied | day 28, last step |
| `accounts`: `declared_adult`, `age_assurance`, `receive_calls`, `practice_requests`, `call_settings_revision` | set to a fixed value, the same for all (`false`, `declared`, the defaults) | day 28; they cannot be empty |
| `accounts.install_id` | always empty since 029 | |
| `call_kind_switches`, `consent_era`, `schema_migrations`, `livekit_sweep_cursor` | nothing about a person | the cursor holds one call id until the next pass |

**The database proves the shell itself:** a check on `accounts` says that with `erased_at` set, all emptied columns have
their empty value. `terms_version` is a date that must not be empty today: it may be empty only together with `erased_at`.

**Order inside a pair, and why** (MEASURED: a call with a clean-up row refuses to go, 23503):
messages in steps; then in one transaction: lock the friendship row, `pair_notice`, `consent_writers` (takes `consent_ops`
along), `consent_owners`, consents, attendance, participants, calls, `call_refs`, friendship. That is also the lock order
that exists (notice, consent, call). My measuring script took the calls before the consents; the builder tests this order.
If a call has to wait for its room, only the friendship row waits with it. Then talk requests with their calls, friend
requests, the shell.

**The report's reference to the message:** drop the foreign key, keep `message_id` as bare text. It cannot be set to nothing:
the table refuses a copied text without a message id (MEASURED, 23514). Dropping it also takes away an error: a report filed
in the moment of the erasing would fail on the key; without it, it is stored with its copy.

**When a block can protect nobody any more.** A side can come back while its line has a living account, or while its name
is still held (staff find a lost account by its exact name and give a linked code, K3c, which joins the old line). A block
goes when one of the two sides can no longer come back at all. In practice: with the release of D's name, or when L is
gone too. If T-052 E5 brings a mark of the phone, "a mark exists" joins this rule.

## 4. What the other person sees

READ: only the app's screens are quiet; the server still answers about old things.

| L asks for | Today after a block | After a deletion, day 1 to 27 | After the erasing, without the new rule |
|---|---|---|---|
| list of friends, chat, profile | gone | gone | gone |
| `GET /v1/friend-requests` | old request still listed | listed | **vanishes** |
| `GET /v1/calls/:id`, `/v1/talk-requests/:id` | answers | answers | **404** |
| report about an old message or call | 204 | 204 | **404** |
| report about the profile, block | 204 | 204 | 204 (shell) |

So yes: a change on day 28 would say "that was a deletion". And worse, **no** change would say "you were blocked" (or the
person is suspended), which nobody may learn (D-345).

**The rule, the same for everybody, whatever the reason:**
- Requests that are over are listed for 28 days after they were made.
- A call or talk request that is over is answered for 28 days after it was made.
- A message or a call can be reported while the chat of the two is open to L, otherwise for 28 days after it was sent or made.

Everything between D and L is older than the deletion, so on day 28 each of these has already ended by the rule, and the
erasing changes no answer. After a block or a suspension the same answers come at the same time. The app shows only open
requests (READ), so no screen changes. The job sends no event and no push.

What stays visible: when the name is released, somebody who tries to register it learns that it is free. That is after
12 months by my recommendation, and it is accepted there. What a changed app stored itself, we cannot take back.

## 5. The name

- It stays in the row, not as a hash in a table of its own. A hash needs a key that may never change, and staff could no
  longer find the account of a lost phone. The contract already says "the handle for a while".
- On release the row gets `closed.<id>`, the form that a replacement uses today.
- **Danger of an early release:** somebody takes the name and is taken for D by those who knew D. **Danger of never:** names
  run out slowly, and we keep a chosen name for ever.
- While a bar runs the name stays, however long: staff need it to find the account when somebody asks for a lift.
- A replaced account: the same time from `closed_at`. The same phone can still take its own old name back until then.

**Suspended or banned, then deleted.** Day 28: everything of section 3 goes as for everybody. Until the lift stay: id, line,
status, reason, end, the phone's hash, the name, the erasure row, blocks. The lift closes the row and frees the phone, as today.
Then only the name's time is left to wait for, counted from `asked_at`; if it is over, the name goes in the next pass.

## 6. How the job runs

**Locks.** Pair step: `lockPairKeys(db, [D, L], "exclusive")`, the existing helper: both account keys shared, the pair key
exclusive. Last step and release of the name: `lockAccountForStatus(D)`, then judge status and date once more. Rows in the
existing order. `lock-sites.ts` gets the new file with exactly these two sites.
- L's own requests take L's account key shared, so they never wait for a step. Only an act that takes it exclusive (L
  deletes the account, staff suspend L) can wait, for one step.
- 250 ms lock limit, 2 s statement limit. A refused step is put off, never forced, and the next pair goes on.

**Load.** One loop of its own on the maintenance pool, one connection, one step at a time, 20 ms pause after each step. With
nothing due it looks once a minute. It stops between two steps when the server closes.

**What can go wrong**

| Event | Result |
|---|---|
| Stopped or killed at any point | each step is whole or not there; the next start looks at what is left |
| COMMIT without an answer | the same step again finds nothing |
| Two servers | they meet at the pair key and do the same work twice, without harm (MEASURED) |
| Both people of a chat are due | the second one finds nothing |
| A room that never settles | the call and its friendship row wait, everything else goes; word `erase_waits_for_room`; the way out is the operator's recovery in the README |
| One account fails every time | word `erase_failed`; it goes to the end of the queue and does not hold up the others |

**Proof.** The last transaction counts D's rows in every table marked "goes", under the exclusive key; only at zero does it write
`erased_at`. Counted from what is left, never from what was sent.

**Words in the log:** `erase_failed`, `erase_waits_for_room`, `erase_not_closed`, `erase_late` (day 29 is over and
`erased_at` is empty). Each at most once a minute, no id, no count.

**The check:** a command for the person who runs the server. It prints numbers only: due, late, waiting for a room, oldest in
whole days, deletions not yet on the list (section 8). Exit 1 if anything is late. Not part of `/readyz`: a late erasing must not
take the server out of service.

**The switch:** `ERASING=off|on`, off by default, and it must be said in staging and production. The dry run is a command,
not a mode of the loop: per table what would go now, and what would stay for the same accounts. It changes nothing. First real
run: a human reads the dry run, then sets `on`. The 24-hour sign-in hash and the list of deletions do not depend on the switch.

## 7. Measured

PostgreSQL 16.16 in the local container (1 CPU, 512 MB, shared with other agents' test runs, so times vary). 21,001
accounts, 50,020 friendships, 700,000 messages, 150,060 calls, 5,000 reports. Living requests: 30 a second, chat read or
message sent, with their real keys.

| What | Result |
|---|---|
| 500 messages, foreign key of `reports` kept, no index | 269 ms, 187 of them only for the key, growing with the number of reports |
| 500 messages without the key | 7 to 121 ms |
| Finding D's calls / friendships as today | 17 to 34 ms / 3 to 11 ms (whole table) |
| The same with indexes | 0.2 to 0.3 ms / 0.1 to 0.2 ms |
| Deleting 10 friendship rows as today / with the index on `calls.friendship_id` | 164 ms / 9 ms |
| **One account with 100,000 messages** (20 chats, steps of 500, 20 ms pause) | **8.8 s**, 241 steps, half under 13 ms, 95 % under 35 ms, longest 102 ms; 31 MB in the log of changes |
| Living requests meanwhile (quiet before) | 95 % under 21 ms (13), longest 67 ms (23) |
| **Accounts due on one day** (10 chats, 200 messages, 30 calls each), one worker | 38 in 25.6 s. **1,000 would take about 11 minutes** (calculated from this) |
| Living requests meanwhile (quiet before) | 95 % under 10 ms (11), longest 30 ms (47) |
| Two workers that choose the same accounts | 58 finishings for 35 accounts, no error, nothing refused |
| The next due account, without / with index | 22 to 43 ms / 1 ms |
| Counting the messages of 927 due accounts (dry run) | 1.4 s |
| A report about D while D's row is being emptied | stored at once, 10 ms |

After all runs: 74 accounts erased, nothing of them left, 872 reports with their copy still there although the message is gone;
friendships, messages and calls among the living exactly as before (40,000 / 400,000 / 120,000). One run broke off in the
middle through a fault in my script, and the next one simply went on.

**Missing indexes:** `calls (caller)`, `calls (callee)`, `calls (friendship_id)` where not empty, `friendships (account_a)`,
`friendships (account_b)` (today's cover only living friendships), `reports (call_id)` where not empty, and one on `accounts`
for those not active and not yet erased. None on `reports.message_id`, because the key goes.

## 8. After a restore

A backup knows nothing of deletions that came after it: D would be back, living and visible.

1. **The list.** Every minute the server appends new rows of `account_erasures` to a file in the folder `DELETION_LIST_DIR`:
   running number, account id, `asked_at`, `due_at`. Flushed to disk, then marked `listed_at` in the database. Twice in the
   list does no harm. No name, no reason.
2. **T-051 H5** copies this file away from the machine, often (every few minutes), apart from the backup, and **never restores it
   from the backup**. A line may go when the oldest kept backup is younger than the deletion.
3. **At every start**, after the migrations and the era barrier and before the server listens: read the list; every
   account on it that is not closed (or barred) is closed with the ordinary function, with its **old** dates and without events.
   Then the server serves.
4. **The erasing itself comes right after the start**, most overdue first, not before it. Closing takes a moment and makes
   D invisible to everybody; erasing 1,000 accounts takes minutes. `erase_late` is expected in the hours after a restore.
5. **The start is refused** with a fixed word if the folder is missing in staging or production (`deletion_list_missing`),
   or if the list ends before the last number that the database knows as listed (`deletion_list_behind`: an old list).
   A raised `CONSENT_ERA`, the sign of a restore, also needs a list that can be read.

**The gap that stays:** a deletion in the last minutes before the machine is lost is on no list elsewhere. Say so in the README.
**Also undone by a restore, not solved here, for H5:** bans and suspensions placed after the backup, and used invitation codes,
which would work again.

## 9. The other copies

| Copy | What is true | What to do |
|---|---|---|
| Log of changes (WAL) | holds whole pages with old texts for a while; the size rules it, not a time; archiving is off today | H5: if it is archived, it lives as long as the backups, no longer |
| Freed pages | the bytes stay in the file until the place is used again; ordinary clean-up does not wipe them | disk encrypted; no `VACUUM FULL` (stops everybody). We do not promise more |
| Statistics of the database | MEASURED: hold samples of message texts and names | `SET STATISTICS 0` on `messages.text`, the texts of `reports` and `accounts.handle` with its index. Before the first real data: MEASURED, it does not take away samples that are there. Finding a name still uses its index |
| Error log of the database | a refused row is printed with its content | the job's statements carry ids only; `log_parameter_max_length = 0` (README), and a short life for this log (H3) |
| Redis | counters for limits, no content; they end after an hour at the latest | nothing |
| The phone of L | the app stores only the sign-in (READ); screenshots and changed apps we cannot reach | promise nothing about it |
| LiveKit | rooms, no recordings; its own log lines are not ours | H3: life of that log |

**Which sentence of the app is not true?** "What was in it is erased by <date>" and "we erase your profile": the name stays,
and backups live longer. "For a limited time" is not true for a preserved report. Everything else holds once the job runs. Question 3.

## 10. New kinds of content cannot escape

**`safety/erase/map.ts`** (critical through `safety/**`) names every table and every column, each with one word and a reason:
`stays`, `emptied`, `goes`, `own_clock`, or `nobody` (says nothing about a person). There is no default.

1. **Test "everything is named":** makes a new database from the migrations and compares its real tables and columns with the map,
   in both directions. A new table or column is red until somebody has written its word and its reason. So is a new
   foreign key to accounts, friendships, messages or calls that has no place in the order.
2. **Test "it is true":** fills **every** column of D with a mark of its own, red if a column was left without one; runs the job;
   then searches every column of every table for the marks. `goes` and `emptied`: none left. `stays`: still there. So a wrong
   word in the map, or a word that the job does not follow, is red too.
3. The final count of the job reads its tables from the same map.

What the test cannot decide is what is right when content of several people hangs together (comments of L under a post of D).
It only makes sure that somebody decides it before the table exists.

**Files outside the database:** in the same transaction that erases the row, the job writes the file's random name into a table "still to
delete", without a person. A small worker deletes the file, asks the store whether it is gone, and only then removes the line, like
`room_cleanup` today. An account counts as erased only when none of its lines is left; the backup of the files may not live
longer than that of the database.

## 11. Tests that nothing of a living person is erased

- **Random histories:** 12 people, some hundred random acts (become friends, chat, block, report, preserve, call, practice call,
  replace, delete, suspend, lift, linked code, days passing), then the job with random stops and refused locks. A **model** of
  plain rules, not made from the map and written by somebody other than the author of the job, says which row ids must be there.
  Compared exactly, in both directions. Fixed seeds in CI, plus one new one that is printed.
- **Every pair of living people:** all their rows byte for byte the same before and after.
- **Two worlds:** the same story once with a block, once with a suspension, once with a deletion. All answers to L are compared on days
  1, 27, 28, 30, 31, and the time of the answers. Red without section 4.
- **Deliberate faults, each must turn a test red:** erase by line instead of by id; the other person's id for D's; no check of
  the date; `closed_at` for `due_at` after a lift; blocks on day 28; finished without counting; a call with an open clean-up.
- **Stop at every statement**, then go on: the same end as without a stop.
- **Restore:** backup, delete, restore, start with the list, without it, with an old one.

## 12. Slices, in order

Migrations take the next free number (039 is taken by K3c1). Each at most about 400 lines with tests.

| Slice | What | CRITICAL | Must be there |
|---|---|---|---|
| E6a | Migration: key of `reports.message_id` dropped, `erased_at`, `listed_at`, checks, indexes, statistics 0. Map and test "everything is named" | yes | before the first outside tester (statistics) |
| E6b | The list of deletions: writing, reading at start, refusals. README for H5 | yes (`auth`) | **before the first outside tester** |
| E6c | The 28-day rule in reads and reports, "two worlds" test | yes (`safety`, `calls`, `talk`) | before the first erasing |
| E6d | Erasing a pair: messages, calls, consents, requests. Stop and lock tests | yes | before the first erasing |
| E6e | Last step, count, `erased_at`, sign-in hash, release of name and blocks. Test "it is true" | yes | before the first erasing |
| E6f | Random histories with the model (tests only, another author) | tests of a critical path | before `on` |
| E6g | Loop, switch, words in the log, dry run, check, README | wiring in `app.ts` | day 27 after the first deletion |
| E6h | Contract text, sentences in the app, staff screen (below) | contract yes | with the answer to question 3 |

If E6d or E6e grow past 420 lines: cut talk requests, or the release of the name, into a slice of their own.

**What this changes elsewhere**
- `staff/report.ts` (K3a): after the erasing, friendship and call of a report are gone. The screen must say "not stored any more", not
  "were not friends". And the question "You know one of these two" can no longer find a former friend who was erased.
- The promise in the contract must also name that the account was deleted and when (F-T-052-186).
- Open-to-talk (D-250) wants to count L's three good practice calls. Calls with D disappear, so L needs a count of one's own.

## 13. Questions for the user

**1. How long does the name of a deleted account stay taken?** If it is free again, somebody else can take it and be mistaken for
the person whom others knew.
(a) (recommended) 12 months, then it is free. (b) For ever. (c) Only until the erasing, about 30 days.

**2. A chat that ended because one of the two blocked the other: how long do we keep its messages?** Nobody can open it again, but
today it stays stored as long as both accounts exist.
(a) (recommended) It is erased 30 days after the block, as after a deletion. Reports keep their copy. A small slice of its own after E6.
(b) It stays until one of the two deletes the account.

**3. May the app say more exactly what stays after somebody deletes the account?** Today it says that everything in it is erased by a
date, about 30 days later. It does not say that the name stays taken for a while, that copies in our backups live some days longer, and
that a report is kept longer if we must keep it.
(a) (recommended) Yes, one short sentence for each of the three, with the lengths that are decided. (b) Leave the text as it is.

**4. How long do we keep backups?** A deleted person is still in them until they are overwritten. Longer helps if a fault is noticed late.
(a) (recommended) 14 days. (b) 30 days. (c) 7 days.

## 14. The ten decisions

1. **Kept**, with additions: `created_at`, `lock_seq`, `profile_set` ("was used") stay too, and the name for its time.
2. **Kept, and wider:** calls, requests and the friendship row of the pair go as well; the promise names them.
3. **Kept.** The reference is let go by dropping the key; the bare id stays, because the table demands it next to the copy.
4. **Kept**, with a rule for "can still protect" (end of section 3).
5. **Kept.** The staff log keeps account ids for ever, so a shell can never be removed either.
6. **Kept.** The price: one call and one friendship row can stay past day 30. The check and the log say so.
7. **Kept**, without an erasure row of their own, because staff would read it as a deletion.
8. **Kept**, measured in section 7.
9. **Kept, one change:** it starts on day 28, not on the date itself, and the word for late comes after day 29.
10. **Kept.** The list of deletions and the emptying of the 24-hour hash run without the switch.

## 15. What I am not sure of

- **The model test is the real protection.** If the same agent writes the job and the model, both can share one mistake.
- Section 4 rests on "everything between D and L is older than the deletion". I read the writing routes and found no exception, but
  did not run the two-worlds test. A new route that writes something about a closed account would break it.
- The times come from a shared machine and one shape of data, without network delay to the database. The order of size is safe, the
  milliseconds are not. Longer chats' texts and an almost full disk were not tried.
- The list and the restore are not tried, only designed after the era barrier. Where the file lies in the server's container, and whether
  that folder is writable, belongs to H3 and H5.
- An account 28 to 30 days old that sent requests but never saved a profile stops counting for the limit of 3 accounts up to two
  days early. I accept that.
- A report about a call loses the facts of the call on day 28 (when, how long, who was there). If staff need them, they must be
  copied when the report is filed, as the message is. I would decide that before practice calls are switched on.
