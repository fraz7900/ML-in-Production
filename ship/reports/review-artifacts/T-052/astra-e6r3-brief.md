# Astra: the design of the erasing job, last short check (revision 3)

Design only, no product code. You are fresh and wrote none of it. Rounds 1 and 2 failed (`data/reviews/t052-e6-design-astra-r1.json`, `-r2.json`; probes and traces `ship/reports/review-artifacts/T-052/astra-e6/` and `astra-e6r2/`). Restoring a backup is out: the first test has none (D-544). Main checkout `/home/fraz79/projects/paseo-trial-repo`, read only.

**Read:** `ship/reports/review-artifacts/T-052/e6-design.md` (228 lines), `e6-restore-notes.md`, `e6-design-r3-brief.md`; in `ship/decisions.md` D-523, D-541, D-544, D-546; code at `d4c1ef37` (the joined server) and `01803ec2` (bio for staff, migration 041).

**Settled by the orchestrator, not to be judged again:** reporting for 48 hours, erasing from hour 48, promise 72 (D-546); chats of somebody barred for ever stay; a server that stood still for more than a day waits for a human; question 45 is with the user.

**This is a delta check.** Findings to close or keep: F-T-052-360, 368, 370, 375, 426, 432, 433, 434, 435. For 363, 364, 366, 367, 427 to 431, 436, 437 only: does `e6-restore-notes.md` name each with what it demands? Status `deferred` if yes.

**New in this revision, look hardest here:**
1. `ended` and `barred_at`: every way of ending and barring in the code (staff command, closing, deletion while suspended, new account on the same phone, lift that closes, ban out of a suspension, expiry of a suspension without a lift). Is one missed, stored twice, or emptied too early? Does the trigger bring a lock or an order of locks that the scans forbid?
2. The line: two servers, a restart, a clock that jumps, the very first start, a report at the same moment as the line moves; can a message be erased that a report was still allowed to read, or be reported after it was refused?
3. The chat step without a pair key: is there any path that writes a message, an opener or a consent into an ended pair?
4. Does anything tell L which of the reasons it was (answers, times, counts, events, the return after a lift)?
5. Dropping the foreign key of `reports.message_id`: what in the code or in the staff command relies on it?
6. The first part alone (F1 to F7) running for 27 days without the second: is any state left that hurts?
7. The slices: order, missing work, what the third author must test that is not named.

**What counts:** a MAJOR needs a trace through real code or a run that shows it, and must matter for the first test or for the promise to a deleted person. Wishes and wording are MINOR. If the design is good enough to build, say PASS and list what the builders must take with them.
**Runs:** a few small ones, only in your own test database `yaarian_astra_e6r3_test` on 127.0.0.1, dropped by you by its full name; no probe that kills connections or processes; one run at a time, one worker. Your folder is in my message: `git switch --detach d4c1ef37`; untracked files there are somebody else's. Short plain commands: no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, never `npx`; a dcg block is reported and not walked around. No fetch, install, container, push or pull request. Scratch only in `data/astra-e6r3/` at the root of your folder; leave it until I have copied it. The repository is public.
**Result:** `data/t052-e6-design-astra-r3.json` in your folder, form as in round 2 (`line` one number, `decision` null, status `open`, `fixed`, `deferred`, `regressed`), new ids F-T-052-476 to 495. End: verdict, the old findings in one line each, new findings, the list for the builders, what you did not verify.
