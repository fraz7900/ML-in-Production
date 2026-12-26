# T-052 E6: notes for a later design of "restore a backup"

Not a design. The first outside test has no backups and no replica (D-541, D-544): if the server breaks for good, the test begins anew. Starting a server on a copied or restored
database is not supported. Before a larger test this becomes a task of its own. This page keeps what revision 2 of the erasing design proposed and why it failed the second check
(`data/reviews/t052-e6-design-astra-r2.json`, `T-052/astra-e6r2/`).

## 1. The problem
A restored database is older than the last hours. Everything that ended in between is alive again: deleted accounts, sign-ins, blocks, bans, the keeping of evidence.

## 2. What revision 2 proposed
- **A journal**, a file outside the database: one line for each closing for good, with number, installation id, account id, cause, its times, a bar with its end, and a checksum over itself and the
  line before. Order: number and line in the transaction, COMMIT, line to disk, only then the answer. No name, no phone, no reason.
- **A beat:** once a minute a number goes up in the database and then in a second file. Database behind file = restored.
- **A start check:** a server whose database is older than the journal refuses to start, before consent era, webhook, routes and jobs. The staff command asks the same.
- **A copy away from the machine** every minute, apart from the backups and never restored from them.
- **One offline command, `after-restore`,** run by a human while no server runs:
  1. refuse if another client is connected, if `CONSENT_ERA` was not raised, or if the journal does not fit; until here nothing is changed;
  2. print the time of the backup, of the last beat, and the number of closings to repeat; the human types yes;
  3. repeat the missing lines in order, one transaction each, by exact account id and with the old times: active → `closeAccount`; barred → `endForBarred`, the bar stays; a bar that the
     backup does not know is set again first; already closed → add missing rows; account not there → only if it was created after the backup, never another account by name or line;
  4. delete all open invitation codes, because used ones would work again;
  5. erase everything that is overdue;
  6. last: raise the beat above that of the file and write the era as done. Broken off before this, no server starts, and a second run goes on where the first stopped.
- **Way out without a journal:** the same command with `--without-journal`; the human types since when closings are unknown.

**Known losses that it named:** new blocks, bans, lifts, reports and their keeping since the backup; somebody replaced after the backup needs a new linked code; a deletion in the last minute before the machine was lost
(accepted in D-537); a repeated question after a deletion gets 401. An image older than the journal does not know the refusal.

**TRIED then:** 295 closings by 8 writers, 25 rolled back, 26 "died" before the file: no gap, no line too many. The restore itself was tried only by putting old rows back, never with a real backup.

## 3. What the findings demand of a later design

| Finding | What went wrong | What a later design must have |
|---|---|---|
| **428** BLOCKER | sign-ins that had ended work again | end every restored sign-in, or prove which ones were alive, before the server listens |
| **430** BLOCKER | a report that was put under keeping after the backup is unkept again, and the clean-up deletes it | no automatic deletion before keeping, blocks and bans have been brought up to date, in this order; until then reports are set aside |
| 363 | the copier stops, and the loss grows beyond the accepted minute without anybody knowing | the age of the copy is proven from the far side; a closing is refused, or the operator called, when it is too old |
| 364 | an older but valid copy of the journal looks complete | the latest number is known in a second place that is independent of the copy; the installation's identity; the old server is shut out |
| 366 | a repeated closing took the status that the backup shows | repeat by the cause in the line, with the times in the line. A replacement never creates the row that says "deleted by the person" |
| 367 | a break in the middle left a database that looks normal | a stored state "being restored" that every program asks, one exclusive lock for the whole command, the consent reset as a step of it |
| 427 | "created after the backup" was judged by `created_at`, which is the start of the transaction | absence is judged by the order of registrations (`lock_seq`) against what the backup could see |
| 429 | `--without-journal` can bring back old closings without a word | the database stays offline until somebody has settled the unknown time; no sentence to type replaces this |
| 431 | a row lock was to protect a file | one writer with a number that shuts out an older one, or the lines go to a store that does this itself |
| 436 | a retry gave the success before the line was on disk | every answer that says "closed" writes first: the 24-hour receipt, the staff's "already closed", a lift |
| 437 | restored before the last day, with the erasing switched off, an account is late and nobody sees it | after a restore the erasing must be on, or the start says what falls due and when |

Only smaller: 362 and 365 (each cause has its own line; the journal is not shortened) were settled and stay good.

## 4. Order that the findings suggest
Offline → shut out the old server → prove that the list is complete → sign-ins end → bans, blocks and keeping → closings with cause and old time → consent reset → codes → erase what is overdue → look at the numbers → open.

## 5. What is stored already, so nothing new is needed now
- **Kind and exact time of every closing for good:** `accounts.closed_at`; `account_erasures.asked_at` and `due_at` for a deletion and for a closing by staff; `staff_log` tells the second from the first; closed with neither = replaced.
- **Order of registrations:** `accounts.lock_seq`. **Bars:** `staff_log`, and with 042 `accounts.barred_at`.
- **Missing, to be decided then:** `blocks` have no time (a block of two friends can be dated by `friendships.removed_at`); the keeping of a report is in `reports.preserved_at` and `staff_log`.
- All of this lies in the same database. What a later design needs first is a second place, not another column.

## 6. Open for that task
How often, where and how long backups are kept, and who holds the key; whether the erased chats (3 days) and accounts (30 days) then need a sentence about copies in the app;
whether a managed database with its own point-in-time copy makes the journal unnecessary; a rehearsal with a real backup, broken off at every step.
