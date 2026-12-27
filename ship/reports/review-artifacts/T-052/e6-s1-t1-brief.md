# T-052 E6 part 2, slices S1 and T1: the map of what is stored, and pairs that are no longer open

Chats that ended are erased by the server (`ERASING=chats`, F1 to F7, in main). The rest of a deleted account must be gone by day 30 after the deletion, and today that is handwork. Part 2 lets the server do it: 11 slices (S1 to S6, T1 to T5) and a test by a third author (S7). These are the first two. **Neither of them erases anything; `ERASING=all` stays refused.**

**Read first** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` Parts C and D, then `ship/reports/review-artifacts/T-052/e6-design.md` (revision 3a) whole, and sections 5, 6, 8 again. The design was read at migrations up to 041; main has 042 and part 1 now: **where the design and today's code differ, the code counts, and you say so in your read-back.** `ship/decisions.md`: D-532, D-539, D-544, D-546.

**Base of both:** main `27f2f4440073a7f1bb05e019b8bc930d3cbaa705`. My message names your slice, folder and database.

## S1: `agent/T-052-s1-map` (CRITICAL: `safety/**`)
1. **`services/backend/src/safety/erase/map.ts`:** every table and every column of the database gets one word (what happens to it) and a short reason, as in section 6. Nothing else: no erasing, no SQL that changes data. Later slices read the map; so its form must let S2 to S6 ask "which tables does this step empty" and "which must be counted before the end".
2. **A test that compares the map with a fresh database in both directions:** a table, a column or a foreign key without a word is red; a word without a table or column is red; a text column of a person that keeps statistics is red. The message names what is missing and where to write it, so that somebody who adds a table in a year understands it at once.
3. Statistics: part 1 has set them off for some columns. Compare with the migrations and say what you find; if a column is missing that the design wants, do not write a migration: report it (S2 brings the next one).
4. Leave a place for files outside the database (section 6, "Files outside the database, later"): only a comment of one or two lines, no code.
5. Faults to plant, one at a time, each proven loaded: a table left out, a column left out, a foreign key left out, a word for a column that does not exist, a text column with statistics.
About 250 lines; past 350 stop and tell me the cut.

## T1: `agent/T-052-t1-ended-404` (CRITICAL: `consent/**`, `calls/**`, chat)
1. **Look first, without a key (359, 433, 479):** every route that needs an OPEN friendship (chat; consent, both old PUTs and v3; making or answering a call; `lockOffKeys`) looks first whether the pair is open, without a lock, and gives 404 if it is not. So nobody waits behind the erasing job for a pair that is gone.
2. **After a wait, a missing row is 404, never a crash:** every `row!` in those routes is checked. Name each place in your report.
3. **Not these:** reporting a person, blocking, reports of a message or a call within the 48 hours, reading the history of calls (T2 brings that rule).
4. **Nothing may be learned from it:** the answer and its form are the same as today for a stranger, an unknown id, a blocked, an unfriended and a closed pair; no new difference in time that tells which reason it was. The v3 consent routes keep their fixed time of 2 seconds (README, "Consent v3 reply timing"). The one order of locks stays; the lock scans are green without a new exception; if you need one, stop and ask.
5. **Tests** on the real routes with real locks: the job's place is taken by a transaction of the test that holds the pair's key exclusively; for an ended pair the answer comes without waiting, for an open pair it waits as today; the row disappears while a request waits. Faults to plant: the look left out in one route of each kind; one `row!` put back; the look taken inside the key.
6. **One small extra, its own commit, tests only: F-T-051-790.** `src/consent-legacy-rise-stamps.test.ts`, test "legacy rise authorizer reads both toggles and both stamps in one statement": it counts by connection, and also counts the COMMIT of the message sent afterwards when that gets another connection. Evidence and the forced case: `ship/reports/review-artifacts/T-051/legacy-rise-flake/`. The repair tried there: in the `else if`, ask `dispatcherClients.has(this)` instead of `authorizerClients.has(this)` (and drop what is then unused). It must be green in the forced case and still red with a planted second read.
About 250 lines without point 6; past 350 stop and tell me the cut.

## Both
- **First** a read-back in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know), and below it, in at most 12 lines, the places you will change and what is unclear, with your recommendation. Then stop and wait for my go.
- Test first; the red commit first where a fault exists. No change in `packages/shared`, no package, no migration, no README beyond one sentence that your slice makes untrue.
- Checks: the touched areas, `src/lock-sites*.test.ts`, `src/safety/**`, for T1 also `src/consent*`, `src/calls/**`, chat; typecheck; lint. No full backend run: I do that. At most 2 workers. Vitest with `--no-fsModuleCache`.
- Own database on 127.0.0.1, made and dropped by you, by its full name.
- Commands: short and plain; no heredoc, no `sed` or `perl` for edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`. A dcg block: stop that step, report code and command, no other way (exceptions only D-162 and D-583). Asking for escalated permission is the normal way out of your own sandbox: ask with whole scripts I can read.
- `git switch -c <branch> 27f2f4440073a7f1bb05e019b8bc930d3cbaa705`; push with `git push origin <branch>` (never `-u`), when finished and at the latest every 30 minutes. No pull request, no push to `main`, no force-push, no install except `npm ci` from the unchanged lockfile when it is needed (ask).
- Untracked files that you find are not yours. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. Scratch and logs in `data/<slice>/`, made in a command of its own first; old copies of tests belong there, never under `src/`.
- Trailer `Co-Authored-By: Codex <noreply@openai.com>`. At the end: the head, what changed, a table of faults (planted, which test was red, with its message), what you did not run, and a text for the pull request in your scratch. Leave the scratch until I have copied it. No `shipctl report`.
