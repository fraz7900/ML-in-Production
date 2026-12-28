# T-052 E6, S6b1b (the words of the loop): fix pass 1

Project map: `docs/project-map.md`. Slice brief: `e6-s6b-brief.md`, S6b1 point 5. Review: `e6-s6b1b-r1-astra/` (`live.txt`, `live.mjs`, `live.log`, `result.json`), record T-052.139, FAIL at `d86c7b89e8165ce04684ef58d571b1c5d5140e6b`.
Folder: yours, `t-041-197-review-opus`. Branch `agent/T-052-s6b1b-words`, from `d86c7b89e8165ce04684ef58d571b1c5d5140e6b`. Database `yaarian_t052s6b_test` on 5433. Scratch `data/t052-s6b/fix1/`.

## The finding: F-T-052-1820, MAJOR
A call of an ended pair that is still `accepted` 65 hours after the end says `erase_late`, as it should. A pending `livekit_inbox` row five minutes old silences it: no word at all. At 61 minutes only `erase_waits_for_room` stands. When the row is gone, `erase_late` comes back. The call was `accepted` all the time, so the room was never the only thing that held it.
The rule (S6b1 point 5): `erase_late` 60 hours after the pair ended, "unless only a room holds them". A room is the only thing that holds a call when the call's state is one of `ended`, `expired`, `declined`, `cancelled` AND room work stands. `callNotHeldSql` in `src/safety/erase/call-step.ts` looks at the room work alone.

## What to do
1. **Red first, its own commit.** Bring the reproduction (test "Astra nonterminal is a second independent hold" in `live.txt`) into the slice's own words test, as a test in this repository's style: the four moments (before, young row, row over an hour old, row gone), the call `accepted` throughout. It must be red at `d86c7b89` by an assertion about the young row.
2. **The repair.** A left call is late when its state is not one of the four, OR no room work holds it. The four states stand in one place in the file, used by `ready` and by the late question. `erase_waits_for_room` stays as it is and stays independent: a call that is both live and held by room work over an hour old gives BOTH words.
3. **Tests, one each:** every one of the three kinds of room work with a call that is still live (late stays); a finished call held by young room work (no `erase_late`; the reason for the exception); a finished call held by old room work (only the room word). If some stand already, name them and do not write them twice.
4. **Look at the words of the README and of the comments** that this touches ("not calls that only room work holds", "that no room work holds"): they must say what the code does.
5. **F-T-052-1821 (MINOR, stopping during the late questions) is already repaired further up** (S6b2b, F-T-052-1800). Do not repair it here.
6. Do not change an older test. If one expects the old answer for a live call that a room holds, stop and show it to me.

## Faults to plant (each red by an assertion, table at the end)
the state left out again; `AND` in place of `OR`; one state missing from the four, one after the other; one kind of room work left out; the room word tied to the call being finished.

## After that, up the stack (say so first, then go on without waiting if the merge is clean)
The same rule holds in S6b2a1 (`b7d0d66ec7c6ad292fa78cd928a2508dcffe0c14`): `callFreeSql` there is what `erase check` counts as late calls (`report.ts`, `KINDS.calls.late`). **Do not join yet**: two reviews of S6b2a1 and S6b2a2 are running and may bring more. Write in your report which lines there must follow and which test would hold it.

## Rules
Those of your earlier briefs hold (section "Both" of `e6-s1-t1-brief.md`): no heredoc, no `sed`/`perl` edits, no variable in a redirect, every log a new file name written out, no `rm`/`mv`, no `git checkout` of files, never `npx`; a dcg block: stop, report code and command. Every vitest run behind a slot: `flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=… YAARIAN_TEST_DATABASE=yaarian_t052s6b_test …`, `--no-fsModuleCache`, at most 2 workers, one run at a time.
Checks: the words, loop, call-step and queue tests, all of `src/safety/erase/**`, `src/lock-sites*.test.ts`, the README readers; typecheck; lint. No full run: I do that.
`git switch agent/T-052-s6b1b-words` (or `git switch -c` from the head above if it is not there), commits with the trailer `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`, push with `git push origin agent/T-052-s6b1b-words`. No PR. About 60 lines; past 120 stop and tell me.
At the end: full head, what changed, the table of faults with messages, what you did not run. Leave the scratch.
