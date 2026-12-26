# J3f: tests and manual for the small cleaning and the accept answer (T-052 F4, T-055 P1, MINORs)

Part of: the server for the first small test (`docs/project-map.md`). Branch `agent/T-051-j3f-small-tests` from `agent/T-051-j4c-server-in` at the head in my message (F4 and P1 are in it; both PASSED). Results in the main checkout `/home/fraz79/projects/paseo-trial-repo`, read only: `data/reviews/t052-f4-{opus,s}-r1.json`, `t055-p1-{opus,s}-r1.json`; probes `ship/reports/review-artifacts/T-051/{srv3-o,srv3-s}/`. Read `docs/lessons.md` Parts C and D, D-549.

| Id | What must be true |
|---|---|
| 611 = 620 (T-052) | A test holds that the server starts the small cleaning (only with `maintenance`), that it runs a second time and again after a failure, and that a stop waits for a pass under way. The repairs already work: only tests, unless one turns out red |
| 610 = 621 (T-052) | The README says what is true: which two things are cleaned by themselves (the sign-in hash of a deleted account after its 24 hours; invitation codes a day after their end, linked ones too), what `small_clean_failed` in the log means and what to do, and what is NOT erased yet (the 30-day erasing itself). The sentence "Nothing is erased yet" goes only as far as it is wrong |
| 622 (T-052) | One pass is bounded as a whole: when the pool is full, the second step does not wait a second 2.5 s after the first has just failed for want of a connection. Measure before and after |
| lock rule (T-052) | The lock-site lists have a rule that names `account_erasures` as they have one for invitations; a fault (the rule's subject written without its lock) turns it red |
| 280 = 290 (T-055) | `since` in the accept answer is compared with the column in the database, not with a second answer of the same function |

**First commit:** the tests, each with the fault that turns it red (for 622 a red test). Then the few product lines.
**Faults, one by one,** vitest's file cache off, proven loaded, taken back, in a table: the start left out; the repeat left out; the stop that does not wait; the second step after a full pool; `since` from the clock; the lock rule.
**Size:** under 20 product lines, README apart; past 35 stop.
**Do not touch:** `app.ts` (another slice is under review there; tell me if you need it), `delivery.ts`, `src/staff/**`, contract, migrations, limits.
**Rules:** own test database `yaarian_j3f_test` on 127.0.0.1, dropped by you by its full name; no killing of what is not yours; no container, install, fetch, PR or full run. Plain short commands: no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; a dcg block: stop and report. No older test is changed without my yes. Checks: touched tests, `src/auth/small-clean*`, `src/friend-request-answer*`, `src/lock-sites*`, `src/logging*`, typecheck, lint. Public repository. Trailer `Co-Authored-By: Gemini Helium <noreply@google.com>`. Push. Text `data/pr-t051-j3f-body.md`, "not verified" first.
Read-back first (five lines), then wait for "go".
