# T-052 E6: the job that erases what a deleted account contained (revision 2)

Design only, read and tried at `ea314bd8`, with 039 (K3c1) and 040 (T-055) read on their branches. "D" is the deleted account, "L" any
living person. TRIED = done in my own test database, revision 1 or 2 (section 10). READ = seen in the code. The rest is a proposal.
Revision 2 answers F-T-052-356 to 375 (table at the end) and follows the orchestrator's decisions 1 to 8.

## 1. In short
- One account id at a time, never a line. First D's **profile**, in a step of its own. Then pair by pair (D and one other person), in small
  steps. Then it counts what is left, and only at zero it writes `erased_at`.
- It starts 28 days after the closing, so that all is gone by day 30. The server tells nobody about finished things older than **27 days**,
  whatever the reason, so the erasing changes no answer.
- Version 1 releases no name and removes no block and no restriction. Every closing for good gets a line in a **journal**, a file outside the database, before the person gets the answer.
- A server whose database is older than the journal does not start until a human has run one command, offline.

**Where I differ from the brief, please confirm**
1. The column "used" (decision 2) is filled by the step that takes the evidence away, not at every place that writes a request. Same
   result (TRIED), no writing place that somebody can forget, and it need not be there before the first tester (section 4).
2. The journal never holds an `unsure` closing (decision 4): the database commits first, the file is written second, the answer goes out
   third. So nothing has to be told apart at the replay (section 7).
3. Two things more before the first outside tester: the map with its test, because T-055 adds columns right now; and the first half of the
   restore command, because a server that refuses to start needs a way out from the first day.

## 2. When an account is due
One new table `closings`, one row per closing for good: number, account id, cause, times, `due_at`, and the bar if one ran.
No foreign key to `accounts`: after a restore it can name an account that the backup does not know.

| Cause | Written by | `due_at` |
|---|---|---|
| `deleted` | the person, also while suspended or banned (then the row is not closed, and the line names the bar and its end) | asked + 720 h |
| `closed_by_staff` | K3c `closeForPerson` | asked + 720 h |
| `replaced` | registration on the same phone | closed + 720 h |
| `lifted` | the lift of a deleted account, which closes it only now | that of the deletion, never later |

`start = smallest due_at of the account - 48 h`, elapsed hours by the database's clock. A lift or a second closing moves nothing.
The table is not `account_erasures`: staff read "deleted by the person" from that one. The migration fills it for accounts already closed.
A line whose account is active must not exist: nothing is erased, word `erase_not_closed`.

**If the clock was wrong.** Rows of a pair can then be younger than the deletion. Before each pair the job looks whether everything
between the two is already past the 27 days. If not, the pair waits, with the word `erase_waits_for_clock` on day 28, two days before
the promise ends, so that a human can look. On `due_at` the promise to D wins and the pair is erased. L then sees a
finished thing vanish early, at most once and only after a clock set back by more than a day.

## 3. Every table and column
28 tables and 200 columns at `ea314bd8`; 039 adds one column, 040 six.

| Table, columns | What happens | When, why |
|---|---|---|
| `accounts`: `interests`, `languages`, `bio`, `quiet_hours`, `client_version`, `email_confirmed_at`, `terms_version` | emptied | **profile step, first** |
| `accounts`: `declared_adult`, `age_assurance`, `receive_calls`, `practice_requests`, `call_settings_revision`, `profile_set` | one fixed value for all | profile step; they cannot be empty |
| `accounts`: `id`, `lock_seq`, `line_id`, `status`, `created_at`, `closed_at`, `handle`, new `used` | stay | the shell. Staff log and journal name its id for ever |
| `accounts`: `suspended_until`, `status_reason`, `install_hash` | stay while a bar runs | the lift empties them, as today |
| `sessions` | gone since the closing | counted again |
| `messages`, `consent_ops`, `consent_writers`, `consent_owners`, `consents`, `pair_notice`, `friend_requests` | go, both sides | pair |
| `friendships`, with the question of 040 | goes | pair, last row. If a room holds it back, the question is emptied at once |
| `calls`, `call_participants`, `call_attendance`, `talk_requests` | go, both sides | pair, in groups, only calls that are over and settled |
| `call_refs` | the id stays 30 days longer, then goes | section 6. Longer while a report names it |
| `room_cleanup`, `room_provisioning`, `livekit_inbox` | not touched | never by a clock (D-001) |
| `reports`, with `bio` of 040 | own clock | only the foreign key of `message_id` goes; the bare id and the copy stay |
| `blocks`, `call_kind_restrictions`, `staff_log` | stay | decision 1; D-498 |
| `account_erasures`: hash and its end / the rest | emptied after 24 h / stays | without the switch, before the first tester (374) |
| `invitations`, with the closed account of 039 | go with their use, else a day after their end | a small cleaning of their own (372) |
| new `closings`, `closing_journal` | stay | no name in them |
| `call_kind_switches`, `consent_era`, `schema_migrations`, `livekit_sweep_cursor` | nothing about a person | |

**The database proves it itself:** two times on `accounts`, `profile_erased_at` and `erased_at`, each with a check that the emptied columns
have their empty value. `terms_version` may be empty only together with `profile_erased_at`.
**Dropping the key of `reports.message_id`:** the migration first copies the text of any report that has a message id and no copy, and
stops if one is left. Migration 025 did this for its time, but its check allows an id without a copy.
**What version 1 keeps so that names can be released later** (first one due after 12 months): the times in `closings`, `handle`,
`line_id`, blocks, restrictions, the closed account in a linked code. That later rule must judge the whole line in both directions
(`lineBlockedSql`), hold the keys of the line, and wait until no linked code to the line is open. Not designed here.

## 4. "Used" is a fact of its own (356)
Today `usage()` in `auth/replace.ts` reads requests and reports. If D's row goes, L's living account counts as unused and is closed without
the question. The new column `accounts.used` has three words, and nothing ever lowers it:
- `reached`: a profile was saved, a request was sent (also a held one), or one that was seen was accepted;
- `answered`: a request that was seen was declined, nothing more. Counts only while the account lives, as today;
- `no`.

**Who writes it:** the profile step for D, and each pair step for **both** people, in the same transaction, before the requests go. The query keeps
its old form and gets "or the column". A report counts as long as it is kept, as today. Replacement holds L's key exclusive, the pair step
holds it shared, so one sees the other's work whole or not at all.
TRIED with nine kinds of request, each for a living and a closed L: without the column six of nine change, with it none.
A test also refuses any other place in the code that deletes friend requests. For the same reason the later "three good practice calls"
(D-250) needs a count of L's own.

## 5. What the other person sees: one limit of 27 days

**For everybody, living friends included, whatever the reason:** 648 hours after a request, a talk request or a call was made, the
server no longer knows it. A message or a call can be reported while the chat of the two is open to L, otherwise for 648 hours after it was sent
or made. Shorter times that exist stay (requests without a call: 24 to 48 hours). The 24 hours up to the start of the job are the margin.

One function in one file gives the condition. It is asked in the first plain read, before any lock, and again after the last wait:

| Route | Today for an old thing | New |
|---|---|---|
| `GET /v1/friend-requests` | listed | not listed; judged before the limit of 200 rows |
| `POST /v1/friend-requests/:id/actions` | 409 | 404 |
| `GET /v1/calls/:id`, its actions, its token | 200, 200, 403 | 404 |
| `GET /v1/talk-requests/:id`, accept, decline, cancel | 200 or 409 | 404 |
| `POST /v1/talk-requests` with an old key | 200, the old request | a new request (below) |
| `POST /v1/reports` with a message or call | 204 | 404, except between people whose chat is open |

- **The key of a talk request ends for everybody after 48 hours,** also of accepted ones: the pass that deletes old requests empties it. The
  contract says so. The unique index ignores empty keys. The guard of 026 refuses the change today; it gets this one exception (TRIED).
- A call and its talk request go in one transaction, so no answer ever shows "accepted" without its call.
- **After a block** (371): a message that is already older than 27 days on that day can no longer be attached to a report. The person can still be
  reported, for ever. I found no way to keep attaching longer without telling a block from a deletion.
- Staff see "not stored any more" for a missing friendship or call, never "were not friends". They read a report in one snapshot.
- The job sends no event and no push. What stays visible: on day 28 a block or a report against D may wait for one step, some ms.

## 6. The steps
**Locks.** Profile and last step: `lockAccountForStatus(D)`. Pair step: `lockPairKeys(db, [D, L], "exclusive")`. Rows in the existing order.
Each step is one transaction on the maintenance pool with **one budget of 1 s for all its waits and statements** (`transactWithin`), 250 ms for a
lock. A refused step is put off, never forced.

1. **Profile** (370): empties D's row, sets `used`, checks, writes `profile_erased_at`. It depends on no room and no other person.
2. **For each other person**, children before parents, each line in steps of its own:
   messages by 500; `consent_ops` by 500, then `consent_writers` by 500, then owners, consents, notice; friend requests, with `used`.
3. **Calls by 50**, only those that are over, without clean-up, provisioning or a waiting webhook: attendance (by 500 first), participants, calls,
   their talk requests. **Before the COMMIT it counts attendance and participants of exactly these call ids** (369), then sets
   `call_refs.retired_at`.
4. The friendship row, when no call names it.
5. **Last step:** counts D in every table that the map marks "goes", and looks for leftovers that hang on nobody: attendance whose call is
   gone, talk requests "accepted" without a call. Only at zero: `erased_at`.

**A room that never settles** holds back only that call, its people and connections, its talk request and the bare friendship row: ids and times, no
text, no name. `erased_at` stays empty, the log says `erase_waits_for_room`, the way out is the operator's recovery in the README. The
app's text names this exception.
**A join that comes after its call is gone** (360). Today "no call" means "none of ours", and the event is marked done. New: every call has its
row in `call_refs` already, and it stays 30 days after the call. Webhook and sweep ask it too: a known but retired id means the room must go.
They close it by name (a call id is never used twice) and mark the event done only when LiveKit no longer has the room. The
job reads the inbox but never locks it, so the order "inbox, then pair" holds. An event that comes a moment after the look is
caught this way (TRIED with an early and a late one). A small pass removes ids retired for 30 days that no report and no
attendance row names. That also cleans up after the last report.
**A chat request that waits while the pair is erased** (359). It is true that such requests wait; revision 1 was wrong there. Repair of
today's code, first slice: (a) the first plain read of `keyedActiveFriendship` also looks at `removed_at`, both states and blocks, and
answers 404 without any key, so for a pair with D nobody waits any more; (b) after a wait a missing row is 404, never an error (`friends.ts` 106 and
238, and a check of every other `!` after a wait).
**Running.** One loop, one step at a time, 20 ms pause; when nothing is due, one look a minute. An account that fails goes to the end of the
queue. Two servers do the same work twice without harm (TRIED). Killed at any point: the next start sees what is left.
**Switch** `ERASING=off|on`, off by default, must be said in staging and production. The dry run is a command that counts and changes nothing. First
real run: a human reads it, then sets `on`. Journal, 24-hour hash and expired codes do not depend on it.
**Words in the log**, each at most once a minute, no id, no count: `erase_failed`, `erase_waits_for_room`, `erase_waits_for_clock`, `erase_not_closed`,
`erase_late` (`due_at` is less than 24 h away), `receipt_clear_failed`, `journal_failed`, `journal_copy_late`.
**The check** is a command that prints numbers: due, late, waiting for a room or the clock, oldest in days, hashes older than 25 h, leftovers, age of the
last copy of the journal. Exit 1 if something is late. Not part of `/readyz`.

## 7. The journal
**In the database:** `closings` (section 2), and one row `closing_journal`: this installation's own random id, last number, last checksum, a **beat**.
**In the folder `JOURNAL_DIR`,** outside database and image: `closings.jsonl` and `beat.json`.
A line holds number, installation, account id, cause, its times (created, asked, closed, due), a bar with its end, and a checksum over itself **and
the line before**. No name, no phone, no reason. About 200 bytes, so version 1 never shortens it.

**The order of a closing**
1. In the transaction, as its very last statement: number + 1 and the row in `closings`. This lives inside `closeAccount`, `endForBarred` and
   the lift, with the cause as a required argument, so no way of closing can leave it out.
2. COMMIT.
3. Under the lock of the one row: every row that the file does not have yet is appended and flushed to disk.
4. Only now the answer.

So a number is never missing, the file never runs ahead of its own database, and **every line is a closing that really happened**.
- Died between 2 and 3: the person has no answer. The next writer, or the next start, adds the line.
- The file cannot be written: 503. Asking again gives the same answer from the 24-hour receipt, which also writes first. If the last beat failed, a
  closing is refused with 503 **before** it begins. A replacement whose answer was lost: the phone registers again, as today.
- Staff command: the same function and the same folder; without the folder it does not start.
**The beat:** once a minute the server adds 1 in the database, then writes the number to `beat.json`. If the file shows more than the database, the
database was put back under a running server: it stops itself.
**Away from the machine:** H5 copies the folder every minute, `beat.json` first, apart from the backups, never restored from them. After
each copy H5 writes the time into the folder; older than 5 minutes gives `journal_copy_late`.
**The gap that stays, accepted by the orchestrator (D-537), for the README:** if the whole machine is lost for good within the minute after a
deletion, a restore can undo that deletion.

**What a start sees** (after the migrations, before consent era, webhook, routes, jobs; the staff command asks the same). TRIED, all but the line about the era:

| State | Result |
|---|---|
| same installation, same lines, file not ahead | starts; adds lines that the file lacks |
| more lines or a higher beat in the file: an older database | refused, `restore_not_finished` |
| `CONSENT_ERA` was raised, and the command has not finished for this era | refused, `restore_not_finished` |
| other installation, damaged line, gap, a different line under the same number, fewer lines than `beat.json` says | refused, `journal_mismatch` |
| folder or file missing, although the database has begun one | refused, `journal_missing` |

The beat finds a restore even if nobody closed an account since the backup. The raised era (which the README demands at each restore) finds
the one that the beat cannot: a folder that was wrongly restored together with the database. A line that broke off at the end is no damage: the
database has it, or the start is refused.

## 8. After a restore: one command, offline

`after-restore`, run by a human while no server runs. It does not depend on `ERASING`.

1. Refuses if any other client is connected to this database, if `CONSENT_ERA` was not raised, or if the journal does not fit (table
   above). A backup from before the journal has another installation id and is refused. Up to here nothing is changed.
2. Prints: time of the backup, time of the journal's last beat, number of closings to repeat. The human types yes.
3. **Repeats the missing lines in order, one transaction each, by exact account id and with the old times** (362, 366):
   - active: `closeAccount`; for a deletion also the row of 038;
   - suspended or banned: `endForBarred` and the row of 038; the bar stays, sign-ins and open work end;
   - the line names a bar that the backup does not know: the bar is set again, then as above;
   - already closed: only missing rows are added;
   - not there: allowed only if the line says that it was created after the backup, otherwise refused. Never another account by name or line.
   Each transaction also writes its row in `closings`, so a second run goes on where the first stopped.
4. Deletes all open invitation codes: used ones would work again. Staff make new ones.
5. Erases everything that is overdue, with the steps of section 6 and without pauses (1,000 ordinary accounts: about 11 minutes, calculated).
   What waits for a room is printed and does not stop the start: it needs LiveKit.
6. Last: the beat goes above that of the file and the era is written as done. Before that no server starts, however often it is tried.
**Way out if the journal is lost for good:** the same command with `--without-journal`. It says since when closings are unknown, and the human
types that sentence. Then a new journal begins from what the database knows. Without this the server could never start again.

**Consequences for the README**
- Somebody whose account was replaced after the backup: the old one is closed again, the new one does not exist. The person
  needs a new code, linked to the old account (K3c). The command prints how many there are.
- Somebody who deleted within the last 24 hours and asks again gets 401, not the date: the hash is not in the journal, on purpose.
- Lost since the backup and **not** repeated: new blocks, bans, lifts of accounts that were not deleted, reports and their keeping.
  For H5: bans could later get lines of their own in the same journal.
- A server older than the journal does not know the refusal. After a restore only the present image may be started.

## 9. New kinds of content, other copies
**`safety/erase/map.ts`** names every table and column with one word (`stays`, `emptied`, `goes`, `own_clock`, `nobody`) and a reason; for `stays` and
`own_clock` also until when. Test "everything is named": a fresh database is compared with the map in both directions; a new table, column or
foreign key without a word is red, and so is a column with free text that keeps statistics. Test "it is true": section 11. The last
step reads its tables from the map.
**Files outside the database:** the transaction that erases a row puts the file's random name and a random batch number into a table "still to
delete", without a person; the account remembers only the batch number and is not finished while a line of that batch is left. A worker
deletes the file, asks the store whether it is gone, then removes the line. The files' backup may not live longer than the database's.

| Copy | What is true | What to do |
|---|---|---|
| Backups | hold content until the last copy made before the erasing is gone | question 42; H5 ties the end to that copy |
| Log of changes, freed pages | old bytes stay until overwritten | archive no longer than the backups; disk encrypted; no promise beyond that |
| Statistics | hold samples of texts and names (TRIED); switching off later does not remove them (TRIED) | off **before the first real data**: message text, report texts and copies, handle, both bios |
| Error log of the database | prints refused rows | `log_parameter_max_length = 0`, short life (H3) |
| Redis; L's phone | counters, at most an hour; only the sign-in (READ) | promise nothing about screenshots |

## 10. Measured (local container, 1 CPU, shared, so times vary)

| What | Result |
|---|---|
| 500 messages with / without the key of `reports` | 269 ms / 7 to 121 ms |
| One account with 100,000 messages | 8.8 s in 241 steps, longest 102 ms; living requests 95 % under 21 ms (13 when quiet). 38 ordinary accounts: 25.6 s |
| 20,000 `consent_ops` in steps of 500 / in one, through the parent row | 41 steps, half under 8 ms, longest 38 / 114 ms |
| 1,000 practice calls with 3 connections each, by 50 | 20 steps, half under 22 ms, longest 32; the call with an open clean-up stayed whole |
| A closing with its line on disk, one after another / 8 at once | half under 15 ms, 95 % under 47 / 89 and 161 (my script reads the whole file each time; the real one needs only its end) |
| 295 closings by 8 at once, 25 rolled back, 26 "died" before the file | no gap, no line too many, file complete after the next beat |

Missing indexes: `calls (caller)`, `(callee)`, `(friendship_id)` where not empty; `friendships (account_a)`, `(account_b)`; `reports (call_id)` where not empty;
`accounts` not yet erased.

## 11. Tests
- **Model** (373), by **another author**, from sections 2 to 6 and not from the map: 12 people, random acts, among them clock steps, held
  requests, bars, lifts, linked codes, reports that are kept or run out. After **every COMMIT**, not only at the end: all values of all rows that
  must stay, in both directions, and no forbidden write. Pairs of a living and a deleted person too, not only of two living.
- **Two worlds:** the same story with a block, a suspension, a deletion. All answers to L are compared on days 1, 26, 27, 28 and 30, also actions,
  same keys, lists of 199, 200 and 201, events and pushes, exactly at the limit, and requests that overlap a step.
- **"It is true":** a mark of its own in every column of D that can hold one; flags, generated and empty columns get rows of their own, set by hand.
- **Deliberate faults, each must turn a test red:** by line instead of by id; the other person's id; no look at the date; the date of the lift; a block
  removed; a restriction shortened; a report's copy changed; finished without counting; attendance forgotten; the inbox forgotten.
- **Stop at every statement** and go on; dry run and switch off change nothing; staff reading in the middle.
- **Journal:** the table of section 7, two writers, a full disk. **Restore:** a real backup and a real restore, broken off at every line,
  also for a barred, a replaced and an absent account.

## 12. Slices
Each at most about 400 lines with tests, one critical area each. Migrations take the next free number at merge.
Builders A and B can work side by side; inside a column the order is fixed.

| | Builder A | Lines | Builder B | Lines |
|---|---|---|---|---|
| **Before the first outside tester** | **A1** `closings`, journal, order of a closing, answer after the line. After K3c1 and J4a are in | 400 | **B1** repairs of today: 404 after a wait, no key for a closed pair (359); 24-hour hash (374); expired codes (372) | 250 |
| | **A2** beat, start check, staff check, words, README | 330 | **B2** map, "everything is named", statistics off | 270 |
| | **A3** `after-restore` without erasing; tried with a real backup (with H5) | 390 | **B3** true sentences in contract and app (after 41 and 42) | 150 |
| **By day 27 after the first closing** | **A4** retired rooms: webhook, sweep, cleaning (360) | 300 | **B4** 27 days: friend requests, reports | 300 |
| | **A5** migration (`used`, two times, checks, key of `reports`, indexes), profile step | 380 | **B5** 27 days: calls | 220 |
| | **A6** pair step without calls, `used` | 400 | **B6** 27 days: talk requests, end of the key | 280 |
| | **A7** calls in groups, last step, leftovers | 390 | **B7** staff screen "not stored any more" | 120 |
| | **A8** loop, switch, words, dry run, check, README | 390 | **B8** "it is true", stop at every statement (needs A7) | 350 |
| | **A9** `after-restore` erases what is overdue; full rehearsal | 250 | | |

**By a third author:** the model and two worlds (2 x 400). They can begin after B2 and must be green before `on`. B4 to B6 must be in before `on`.
A3 before the first tester, because otherwise a restore in the first four weeks leaves only two ways: stay down, or go round the refusal. Nothing
can be overdue in that time, so its second half can wait until A9.
"The first closing" counts replacements too.

## 13. Questions for the user
**39 (how long a name stays taken) is not needed now.** Version 1 keeps every name. It must be asked before the first name would be due, a year
after the first deletion, and must then say: a freed name lets somebody pass for the old person, staff can no longer find a lost
account by it, a banned person's name stays, and a name that is free again shows that its owner is gone.

**40. One of two people blocks the other. How long do we keep their old chat?** Nobody can open it any more, neither of the two. Today it lies in
our storage until one of them deletes the account. This is only about storing: whoever wants to report a message after a block can do that for
27 days after it was written, in both cases, and later still report the person. A report keeps its own copy of the message.
(a) (recommended) We erase it 30 days after the block. Less lies around that could ever leak; it cannot be brought back, not even if both want it.
(b) It stays until one of the two deletes the account. Then we store private chats for years that nobody can read.
For blocks from before this change the date is known too: we store when the friendship ended.

**41. Which text may the app show before somebody deletes the account?** Both are true; today's text leaves out some of it.
(a) (recommended) Everything at once, five short sentences:
"Your profile disappears at once and you are signed out. Your friends are not told, and your chats disappear for them too."
"Within 30 days we erase your profile, your requests, your calls and your chats, for both sides. If a call was not closed properly, the record that it
took place can stay longer, without anything that was said."
"Your name stays taken, so that nobody can pass for you. We keep the dates of your account, and who blocked whom."
"Reports by you or about you stay for a limited time, with the message they are about. A report that we have to keep as evidence can stay
longer, without a fixed end. A suspension or ban stays."
"Copies in our backups are gone up to [number from 42] days later."
(b) The first two sentences, and a line "What we keep" that opens the other three. Shorter, but some people will not open it.

**42. How long do we keep backups?** A backup is a copy of everything, in case something breaks. What somebody deleted is still in the older copies.
(a) (recommended) 14 days. The last copy of what we erased is gone 44 days after the deletion at the latest. A mistake of ours can be repaired if we notice it within two weeks.
(b) 30 days. Gone after 60 days at the latest; more time to notice a mistake.
(c) 7 days. Gone after 37 days at the latest; a mistake noticed after a week cannot be repaired.
In all three we keep a list without names that says which accounts were closed, so that a repair does not bring them back.

## 14. Findings

| Finding | What changed | Where |
|---|---|---|
| 356 | Column `used` with three words, written before the evidence goes, for both people; `profile_set` is emptied | 4 |
| 357 | Nothing is released in version 1; what must be kept for later is listed | 3 |
| 358 | One limit in every reading and acting route, before locks and after the last wait; the key ends for everybody; call and request go together | 5 |
| 359 | First plain read refuses without a key; 404 after a wait; my wrong sentence is corrected | 6, B1 |
| 360 | `call_refs` keeps retired ids 30 days; webhook and sweep close such rooms | 6, A4 |
| 361 | Children first, in bounded steps; calls by 50; one budget per step | 6 |
| 362 | Every cause has its line with the exact id and old times; an absent account is never replaced by another | 2, 7, 8 |
| 363 | COMMIT, then file, then answer. The gap of one minute is accepted (D-537) | 7 |
| 364 | Installation id, unbroken numbers, chained checksums, beat; refused before era and listeners; writers one at a time | 7 |
| 365 | Never shortened in version 1 | 7 |
| 366 | Barred accounts are replayed with `endForBarred` and their row, bars from the line; what is lost is named, the receipt too | 8 |
| 367 | Offline, one command, no other client, finish is stored; server, staff, jobs wait | 7, 8 |
| 368 | Elapsed hours, a day of margin, wait and word on day 28, the promise wins on day 30 | 2 |
| 369 | Look per group of calls before the link goes, search for leftovers, later cleaning of `call_refs`, batch number for files | 6, 9 |
| 370 | Profile first, own time and check; the smallest rest is named, also in the app's text | 6, 13 |
| 371 | A maximum; shorter times stay; reporting runs from sending; reporting the person has no end. That the app has a screen for this after a block is not promised here | 5 |
| 372 | Expired codes go a day after their end; the claim still judges the time under the row's lock | 3, B1 |
| 373 | Values, every COMMIT, mixed pairs, overlaps, dry run, replay, other author; hand-made rows for flags | 11 |
| 374 | Own slice before the first tester, without the switch, with word and check | 6, B1 |
| 375 | Only true texts to choose from; the end of the backups is counted from the last copy | 9, 13 |

## 15. Ending
**Smaller:** no release of names, blocks or restrictions and no rule for it; no repeating of closings inside an ordinary start; no `unsure` lines; no
shortening of the journal; one writing place for `used`; no new table for retired rooms.
**Still open:** questions 40 to 42; H5 (the copy every minute, the encrypted place, the end of the backups); a folder that the server's container
may write, which today's image does not have; what else a restore loses (bans, blocks, reports); a place in the app to report a person whose chat is gone (the server takes such a report); staff need the facts of a reported call copied
into the report before practice calls are switched on.

**Not sure**
- The restore was tried only on the two tables of the journal, by putting old rows back, not with a real backup. A3 has to prove it.
- The start check trusts the operator in one case: the folder is restored together with the database **and** the era is not raised. No software
  on that machine can see this.
- Closing a retired room by name rests on "a call id is never used twice" and was not tried against LiveKit.
- The 27 days rest on "nothing new is written between D and L after the closing". I found no exception in the code; two worlds has to prove it.
- The sizes of A1, A3 and A7 are tight. If A7 grows, the last step becomes a slice of its own.
