# T-052 S2a, fix pass 1: staff see the call as it ended (F-T-052-1170, 1171, 1172)

**Read first** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): in `ship/reports/review-artifacts/T-052/`:
`e6-s2a-r1-opus/result.json` (the three findings), `e6-s2a-r1-opus/facts.probe.test.ts` and `faults.mjs` there (reproductions, and the
repair that the reviewer tried: a hint, not the text to copy), `e6-s2-brief.md` section "S2a", `e6-s2a-build/pr.md`.

**Where:** new branch `agent/T-052-s2a2-call-facts` from `261365b040b1d190336c1ce281785406534dbad4` (the old branch stands in another
folder; leave it). The slice against S1 stays small: about 200 lines in all.

## The design (orchestrator)
The copy of the four facts is taken at the report. A friend call that rings then can be accepted a moment later; staff would read "not
answered" for ever. So:
1. **The screen** (`staff/report.ts`) takes the four facts from the call while its row is there, else from the copy, in the ONE statement
   that reads the report (a `LEFT JOIN`), so that a deletion in between cannot show a mixture. "Not stored" only if neither is there.
2. **The database refreshes the copy when a call goes:** in migration 043 a trigger `BEFORE DELETE ON calls` for each row writes the four
   facts of the old row into every report with that `call_id`. All ways of deleting are covered, also a later erasing step and plain SQL.
3. **The one-time fill of old reports goes away.** With 1 and 2 it is not needed: an old report reads the living call, and gets its copy when
   the call goes. So does a report that an older server writes (1171). The check can then be added in one plain statement.
4. An index on `reports (call_id)` where it is not null, because the trigger looks reports up by it.
5. **The copy at the report stays** (`safety/routes.ts` as it is): a report that is under way while a call is deleted is not seen by the
   trigger, and then keeps what it copied itself.
Say in the migration's header in two or three plain lines why there are both a copy and a trigger.

## Red first (a commit of its own, pushed)
- 1170 through the real routes: ring, report, accept, end; staff read answered and the time of the accept; the same after the call's row is
  deleted. Once reported by the caller, once by the callee.
- 1171: a report written with the four columns empty (as an older server does): the screen shows the call; after the deletion it shows the
  same. Instead of the test of the fill: a report from before the migration behaves the same way; one whose call is gone already stays "not
  stored" with four empty columns. (Approved change of that one test; the three refusals of the check at its end stay.)
- 1172: in the route test also a practice call and a call made by the reporter.
- A preserved report and a closed report get the refreshed copy too, and nothing else in their rows changes.
- Deleting a call that no report names works as before.

## Think about and answer
- **Locks:** the trigger takes the report's row after the call's row. Does anything take a call's row while it holds a report's row (staff
  decisions that end live calls, the preserve switch, the clean-up of old reports)? If yes: can it be the same call that is being
  deleted? Show it from the code, with a test if a schedule is possible.
- **The migration on a filled table:** what each statement reads or rewrites, and the locks. The reviewer measured 3.3 s for 200,000 rows
  with the fill; measure again.
- Which tests delete from `calls` and now meet the trigger; `staff/read-shape.test.ts` (it exempts five columns of `calls`): still right?
- The erase map (`safety/erase/map.ts`) needs a word for the index if its test asks for one.

## Proof before "done"
Planted faults, one at a time, `--no-fsModuleCache`, each red with an AssertionError and a count: the screen reads only the copy; only the
call; answered and time from different sources; the trigger left out; the trigger without the time of the accept; caller swapped; kind
fixed; the check for `friend` only; the copy at the report left out (say which test sees it: the schedule "report under way while the call
is deleted", made with a real lock or an open transaction). A table: fault, expected, seen.
Checks: `src/safety/**`, `src/staff/**`, `src/report*`, `src/calls*`, every test whose name holds "migration", `src/lock-sites*.test.ts`,
typecheck, lint. I run the whole suite.

## Rules of work
As in your earlier briefs: no heredoc, `sed`/`perl` edits, `rm`/`mv`, `git checkout` of files, `npx`, `paseo`; dcg or a permission rule blocks:
stop that step, report code and command. No fetch, install, container, PR, `push -u`; push with
`git push origin agent/T-052-s2a2-call-facts`. At most 2 workers; split long runs into independent parts. Scratch `data/t052-s2a2/`, made
in a command of its own first, left until I have copied it. Database `yaarian_t052s2a2_test`, dropped at the end by its full name.
Trailer `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`. The repair of S1 (only `safety/erase/map.test.ts` and `test-db.ts`) is
merged in later, when I say so.

**First** five lines of read-back and at most ten lines of plan, then stop and wait for my go.
**At the end:** the full head, faults, runs with counts, the answers above, the size, the renewed PR text `data/t052-s2a2/pr.md` for the whole
slice S2a, what you did not verify.
