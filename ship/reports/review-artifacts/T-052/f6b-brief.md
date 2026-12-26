# F6b: the erasing job says when it stands still (T-052 E6, repair of F6 and the tests of F1 to F3)

Branch `agent/T-052-f6b-words-and-check` from `1155aa46`. CRITICAL (`safety/**`). Read `docs/project-map.md`, `docs/lessons.md` Parts C and D, the design `ship/reports/review-artifacts/T-052/e6-design.md` (sections 3, 6, 8, 9), D-491, D-546, D-549 in `ship/decisions.md`, and `data/reviews/t052-f1-opus-r1.ledger.json`, `-f2-`, `-f3-`, `-f6-` in the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only). Reproductions: `ship/reports/review-artifacts/T-052/f1f6-opus/`. `ended`, the line and the step are right; do not change what they do.

**Part 1, the repair (own commits, first the red tests)**

| Point | What must be true afterwards |
|---|---|
| F-T-052-586 (MAJOR) | `erase_failed`, `erase_waits_for_clock`, `erase_late` really reach the server's log. One list of words from which the type is made, so that a word cannot be in the type and missing in the log. A test runs the real loop with the server's own logger |
| 587 (MAJOR) | A chat is late 60 hours after its end by the clock of the database, whether the line moves or stands. `erase check` counts it, prints it and exits 1; the loop says `erase_late` also while the line waits. A missing row of the line: `check` says so in a fixed word and exits 1 |
| 588 (MAJOR) | The four red tests get `ERASING: "off"` in their settings (this is my yes to change these older tests, only that line), and a test of its own: staging and production do not start without `ERASING` |
| 592 | `check` prints the clock of the database, the line, and how far `go-on` would move it. `go-on` shows the same and does nothing without `--yes`. README: what a wrong `go-on` costs |
| 593 | Wrong settings give a fixed word and exit 1, no stack trace; started through another path the command works, or refuses with exit 1. As `staff/main.ts` does it |
| 594 | The limit of one word a minute survives a clock that is set back, in the loop and in `warnNotice` (`performance.now()`) |
| 590, 591 | One list for each minute instead of a scan before each step; a pair that failed goes behind all others, also when more than 50 fail. Show the time with 20,000 and 100,000 friendships before and after |
| 595, 537 | README: the two new start words; a database that was filled before 042 keeps its samples and is not taken over |

**Part 2, tests that hold what is right already (own commit, no product line changes)**
538 and 539 (`staff/read.ts` stays as it is; the guard names it as the one known exception), 556, 570, 589. The boundary of report and step in one table, at the microsecond before, at and after the line.

**Proof:** the faults that went unnoticed (`f1f6-opus/faults-result.txt`, `last-summary.txt`, `rest-summary.txt`) and one for each new line, planted ONE BY ONE, each proven loaded and taken back, in a table: fault, test that turned red. "Not run" is an honest entry. Turn vitest's file cache off for them (`fsModuleCache: false`), or a fault gets into the next run.
**Checks:** `src/safety/**`, `src/staff/**`, `src/auth/invitations.test.ts`, `src/calls-off.test.ts`, logging and start tests, the lock scans that name `safety`, typecheck, lint, `bash scripts/check.sh`. No full run (J4c does it). At most 2 workers. Own test database `yaarian_f6b_test` on 127.0.0.1, dropped by you by its full name with a small script that refuses every other name.
**Size:** about 200 product lines; past 260 stop with a cut.
**Rules:** short plain commands: no heredoc, no `sed`/`perl`, no variable in a redirect (also not `$OLDPWD`), no `rm`/`mv`, no `git checkout` of files, never `npx`; files only with your edit tool; a dcg block is reported with code and command and not walked around. No fetch, install, container, image, pull request, force-push; push only your own branch, at least every 30 minutes. No change in `packages/shared`, no package. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public. Trailer `Co-Authored-By: Gemini Helium <noreply@google.com>`.
Read-back first (five lines), then wait for "go".

**Added by the Astra review of F1 to F6:** (the orchestrator fills this in before the start)
