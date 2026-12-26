# F6b: the erasing job says when it stands still (T-052 E6, repair of F6 and the tests of F1 to F3)

Part of: the erasing of old chats for the first small test (`docs/project-map.md`). Branch `agent/T-052-f6b-words-and-check` from `1155aa46`. CRITICAL (`safety/**`). The next slice, F6c, stands on this one and repairs the line, the step and the queue; **leave those three alone here**. Read `docs/lessons.md` Parts C and D, the design `ship/reports/review-artifacts/T-052/e6-design.md` (sections 3, 4, 6, 8, 9), D-491, D-546, D-549, D-555 in `ship/decisions.md`, and the results of both reviewers in the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only): `data/reviews/t052-{f1,f2,f3,f6}-opus-r1.ledger.json` and `t052-{f1,f2,f3,f6}-astra-r1.json`. Reproductions: `ship/reports/review-artifacts/T-052/{f1f6-opus,f1f6-astra}/`.

**Part 1, the repair (own commits, first the red tests)**

| Point (F-T-052-) | What must be true afterwards |
|---|---|
| 586 = 599 (MAJOR) | `erase_failed`, `erase_waits_for_clock`, `erase_late` really reach the server's log. One list of words from which the type is made, so that a word cannot be in the type and missing in the log. A test runs the real loop with the server's own logger |
| 587 = 600 (MAJOR) | A chat is late 60 hours after its end by the clock of the database, whether the line moves or stands. `erase check` counts it, prints it with the age of the oldest, and exits 1; the loop says `erase_late` also while the line waits. A missing row of the line: `check` says so in a fixed word and exits 1 |
| 601 (MAJOR) | `erase check` also prints how many sign-in hashes in `account_erasures` are older than 25 hours, and exits 1 if there is one. (The small cleaning, slice F4, empties them after 24; here only the count) |
| 588 (MAJOR) | The four red tests get `ERASING: "off"` in their settings (this is my yes to change these older tests, only that line), and a test of its own: staging and production do not start without `ERASING` |
| 592 | `check` prints the clock of the database, the line, and how far `go-on` would move it. `go-on` shows the same and does nothing without `--yes`. README: what a wrong `go-on` costs |
| 603 | A word too many (`go-on --help`) is refused before a connection is opened: usage, exit 1, nothing moved |
| 593 = 604 | Wrong settings give a fixed word and exit 1, no stack trace; started through another path the command works, or refuses with exit 1. As `staff/main.ts` does it |
| 594 | The limit of one word a minute survives a clock that is set back, in the loop and in `warnNotice` (`performance.now()`) |
| 605 | After the list of due pairs was read, the loop looks again whether it was stopped and whether time is left, before a step begins |
| 595, 537, 547, 548, 607 | README: the two new start words; a database that was filled before 042 keeps its samples, so `042` belongs on a fresh database before the first data; **042 runs with the server stopped** (my line "while the old server runs" in the F1 brief was wrong and is withdrawn): if the server is not stopped it can end in a deadlock, then nothing has changed, stop the server and run it again (a test shows both). "Nothing is erased yet" goes only as far as it is wrong: name what still has to be done by hand and what must be in before `ERASING` is switched on (section 8 of the design) |

**Part 2, tests that hold what is right already (own commit, no product line changes)**

- 550, 538, 539: the guard for the one definition of the permanent end also notices a word-for-word copy of it; `staff/read.ts` stays as it is and is named as the one known exception.
- 556 = 563: the boundary of report and step in one table, at the microsecond before, at and after the line, on both ways to report.
- 564: the test of a report under way goes through the REAL report route, which waits at its INSERT while the line moves.
- 570 = 579: the last look whether a chat is empty (without it a test turns red).
- 589 = 606: the order of the due pairs, and that `app.ts` starts the loop.
- 549 needs no change.

**Proof:** the faults that went unnoticed (`f1f6-opus/faults-result.txt`, `last-summary.txt`, `rest-summary.txt`; `f1f6-astra/faults.log`) and one for each new line, planted ONE BY ONE, each proven loaded and taken back, in a table: fault, test that turned red. "Not run" is an honest entry. Turn vitest's file cache off for them (`fsModuleCache: false`), or a fault gets into the next run.
**Checks:** `src/safety/**`, `src/staff/**`, `src/auth/invitations.test.ts`, `src/calls-off.test.ts`, logging and start tests, the lock scans that name `safety`, typecheck, lint, `bash scripts/check.sh`. No full run (the orchestrator does it). At most 2 workers. Own test database `yaarian_f6b_test` on 127.0.0.1, dropped by you by its full name with a small script that refuses every other name.
**Size:** about 200 product lines; past 260 stop with a cut.
**Rules:** short plain commands: no heredoc, no `sed`/`perl`, no variable in a redirect (also not `$OLDPWD`), no `rm`/`mv`, no `git checkout` of files, never `npx`; files only with your edit tool; a dcg block is reported with code and command and not walked around. No fetch, install, container, image, pull request, force-push; push only your own branch, at least every 30 minutes. No change in `packages/shared`, no package. No older test is changed beyond 588 without my yes. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public. Trailer `Co-Authored-By: Gemini Helium <noreply@google.com>`. Text `data/pr-t052-f6b-body.md`, "not verified" first.
Read-back first (five lines), then wait for "go".
