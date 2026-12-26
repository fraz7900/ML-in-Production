# T-053 K3e: every report of a flood can be opened, and what the last review of the staff screens left

K3d1 passed, K3d2 failed on one MAJOR (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only: `data/reviews/t053-k3d1-opus-r1.json`, `t053-k3d2-opus-r1.json`, each finding with its repair; probes and planted faults `ship/reports/review-artifacts/T-053/k3d-opus-r1/`). The second reviewer looks at the whole command at the same time; its points come later.

**Branch:** `agent/T-053-k3e-last-points` from `d4c1ef37` (`agent/T-051-j4b-server-in`), first a plain merge of `01803ec2` (staff see and empty the bio), `npm run build:shared`. Another builder works in `staff/codes.ts`, `auth/replace.ts` and calls (K3c1b): leave those.

First commit: the reviewer's `flood.probe.test.ts` as a red test of our own.
1. **556 (MAJOR):** in a line with several reports of one person about one other, `m` goes through ALL of them, in order of time, once round, whatever is closed or added meanwhile; the screen says which one it is ("2 of 5"). Tests with three, five and twelve, one closed in the middle, a new one coming in.
2. **557, 558:** a notice belongs to the report it is about and goes with `m`; `m` without others asks again, as an unknown word does. **559:** a page that has vanished leads to the last page that exists.
3. **465:** in a window that is too narrow no decision is offered at all, and no confirmation shows words or names of people: only the wish for a wider window. This also holds if the window becomes narrow while a confirmation is open.
4. **546:** the friendship that ended last is told, also when one ended by a closing. **547:** name and state in a confirmation come from the reading just before it, never from the report that was read earlier. **548:** after "It changed meanwhile" the screen says WHAT is now different: reason, end, preserved, closed; the end stands on the confirmation. **550:** a new decision sets the "last decision" back.
5. **549:** Ctrl-Z clears the screen before the command stops, and the report is drawn anew after `fg` (the reviewer's `tstp.mjs` shows how).
6. **551, 468, 479, 491 and F-T-055-82:** tests that notice the reviewer's planted faults, above all the expected state that the menu passes for suspend and close; whole sentences are compared, not places in the source.
7. **F-T-055-81:** the README says that the server is stopped for migrations from 040 on.

**How this pass is judged:** a point is done when the red test of ours, driven through the real command, is green without having been changed; then the reviewer's faults and your own are planted ONE BY ONE and the text has a table: fault, file and line, test that went red, its message. "Not run" is an honest answer; "covered" without a run is not. No older test is changed to fit the code. What is not done stands at the top of your report.

At most 350 lines with tests; past 430 stop with the cut. Checks: `src/staff/**`, the lock scans, typecheck, lint, `bash scripts/check.sh`. NO full backend run. One test run at a time, at most 2 workers. Own test database `yaarian_k3e_test`, dropped by you at the end by its full name with a small script in `data/` that refuses every other name.
**Commands:** short plain ones; no heredoc, no `sed` or `perl` for edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; files only with your edit tool; output only in `data/` of your folder. A dcg block: stop that step, report code and command, no other way. No install, container, pull request, push to `main`, force-push; no change in `packages/shared`, no migration. The repository is public. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.
Trailer `Co-Authored-By: Gemini Helium <noreply@google.com>`. Push WIP every 30 minutes. Text `data/pr-t053-k3e-body.md`.
**Before you build:** what is unclear with your recommendation, in at most 8 lines; if nothing is unclear, say so and begin.
