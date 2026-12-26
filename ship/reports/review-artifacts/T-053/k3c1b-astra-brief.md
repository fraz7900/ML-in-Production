# Astra round 2 for K3c1 + K3c1b: linked codes and closing for a lost phone (T-053, CRITICAL)

For ONE fresh Astra. You wrote none of it. Main checkout `/home/fraz79/projects/paseo-trial-repo`, read only. The first Astra round (`data/reviews/t053-k3c1-astra-r1.json`) found nothing that gates but ended without a verdict, because it had no list of what must be shown. Here is that list; the round ends with PASS or FAIL.

**What it is.** Somebody lost their phone. A staff member closes the old account and makes a LINKED code; whoever registers with it becomes the newest account of the same line, and the blocks and bars of that line hold for it. A plain code brings nothing along.

**Range:** `7469e817..43c8b1d5` (K3c1) and `d4c1ef37..8fbfe94f` (K3c1b), judged at `8fbfe94f`. Read `docs/review-protocol.md`, `T-053/k3c-brief.md` and `k3c1b-brief.md` beside this file, D-498, D-502, D-509, D-547, D-549 in `ship/decisions.md`, `t053-k3c1-opus-r1.json` (531 to 537). `t053-k3c1b-opus-r2.json` only after your own verdict is written.

**Known, not to be found again:** 601 to 604, 661, 662 (open MINOR, already in the briefs of the next repairs K3h and K3i). The menus of K3c2 are not part of this.

**Show each point, with the real server over HTTP where a person would use it**
1. A linked code can never bring somebody back past a block, a suspension or a ban of ANY earlier account of the line: older code, two codes, a code made before the bar, an account that was deleted by its person, a lift in between. After registering: friends list, search, a request and a report of the blocked person behave as before.
2. One living account for each line, whatever two things happen at the same moment: two linked codes; linked and ordinary; code and suspension, ban, lift, deletion, closing. Every pair in several rounds with real locks; no deadlock; the lock order of the other sites is kept.
3. A code is used once, expires, and a used, expired, foreign or made-up code gets the SAME answer over HTTP, in words, status and roughly in time; the limit for tries holds.
4. Closing during a ring, a call, an open request, an unread message: the other person sees the same as after a block (events, lists, call end), nothing that says "closed by staff", and at once, not after a timer.
5. The log of the server and `staff_log`: during all of the above no code, hash, handle, account id of a client or text stands in the server's log (search the captured output for the values you used); `staff_log` holds who did what, and no code.
6. The database keeps only the hash of a code; `030`/`038` and the invitation tables fit an older server that still runs, or the README says that it must be stopped.
7. A timeout or a lost COMMIT while closing or making a code: the answer is "not known", and a second try does no harm.
8. Tests that hold nothing: faults of your own in the new lines, ONE BY ONE, vitest's file cache off (`fsModuleCache: false`, or it writes into `node_modules/.vitest-cache` and loads old code), each proven loaded.

**Rules:** your folder is in my message; `git switch --detach 8fbfe94f`, `npm run build:shared`. Own test database `yaarian_k3c1s_test` on 127.0.0.1, dropped by you by its full name; no probe that kills connections or processes of others. The touched tests, `src/auth/**`, `src/staff/**`, typecheck, the lock scans that name these files; NO full run, no container. One worker, one test run at a time; several checks in one script where you can, so that few permissions are needed. Short plain commands: no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; a dcg block is reported and not walked around. No fetch, install, push or pull request; no tracked file stays changed. Scratch only in `data/k3c1-astra2/`, left until I have copied it. The repository is public.
Result: `data/t053-k3c1b-astra-r2.json`, form as in `data/reviews/`, `line` one number, `decision` null, status `open`, `fixed`, `regressed`. New ids F-T-053-690 to 705. A BLOCKER or MAJOR needs a saved reproduction. Write the file early and complete it. Finish with one verdict, each of the eight points in one line, the findings, and what you did not verify.
