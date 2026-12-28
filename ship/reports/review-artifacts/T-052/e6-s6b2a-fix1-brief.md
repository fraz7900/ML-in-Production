# T-052 E6, S6b2 (staff tools and switch): join of S6b1b's repair and fix pass 1

Project map: `docs/project-map.md`. Slice brief: `e6-s6b-brief.md`, S6b2. Starts when the repaired S6b1b head stands (`e6-s6b1b-fix1-brief.md`) and I say go.
Evidence: `e6-s6b2a-r1-astra/` (records T-052.140 PASS for S6b2a1, T-052.141 FAIL for S6b2a2), `e6-s6b2b-r1-opus/` (T-052.138). If the Opus review of S6b2a brings more, I add it at the end of this file.
Same builder, folder, database and rules as in `e6-s6b1b-fix1-brief.md`; no log files, results as text with the Write tool.

Four heads, one after the other, each an ordinary merge of the one below plus its own commits: S6b1b → `agent/T-052-s6b2a1-check` → `agent/T-052-s6b2a-tools` → `agent/T-052-s6b2b-switch`. No force-push. Red tests are commits of their own.

## In S6b2a1 (`erase check`)
1. **F-1820 carried up:** a call counts as late when it is not finished, or no room work holds it. One place in `call-step.ts` for the four finished states and for this rule; the loop's words and `check` both use it. Test in `report.test.ts`: a live call held by young room work counts in `late=`, `result=late` in the mode `all`; a finished call held by it does not.
2. **F-T-052-1924 (MINOR):** all counts of one report are judged at ONE database time. Suggested way: the whole report is one SQL statement, whose `statement_timestamp()` is one, so no shared rule changes; if you see a better way, say so. No `clock_timestamp()` in a count, an age or the clock question. Reproduction: `check-clock.mjs`.
3. **F-T-052-1920 (MINOR):** tests that hold the numbers in `due=` and `oldest_hours=` of every kind with real rows (the reviewer's faults "profile count always 0" and "age always none" must turn red).

## In S6b2a2 (`erase dry-run`)
4. **F-T-052-1922 (MAJOR):** a call that is still live, or that ANY open room work holds however young, is not counted as going. The same condition the step itself uses (`ready` in `call-step.ts`), not a second one beside it. The hour belongs to the warning alone: `waiting_for_room=` keeps its meaning. Add `held=`: the calls of due pairs that do not go now, so that nothing due is silent. Reproductions: `worlds.mjs` cases room, pending, active. The older 59-minute test expects the wrong count: I approve turning it to the right one.
5. **F-T-052-1923 (MAJOR):** one time for the whole preview, as in point 2: `counted_to`, the ages and every count. Reproduction: `drift.mjs`.
6. **F-T-052-1921 (MAJOR): what `dry-run` says while the loop waits for the clock.** My decision:
   - the clock is ahead (long downtime or a jump; `go-on` is what helps): first line `status=erase_waits_for_clock reason=clock_ahead now=nothing`, then the counts under the line `after_go_on:`; they are what the turn after `erase go-on --yes` would erase. A person needs exactly that before they say `go-on`. Exit 1.
   - the clock is behind (`go-on` is refused): `status=erase_waits_for_clock reason=clock_behind now=nothing` and no counts. Exit 1.
   - the missing line stays as it is.
   The reasons are judged by the same rule as `line.ts` (`stepLine`), at the one time of the report; best from one shared expression. `check` keeps its form. The test with 30 days that expects the jump without a word: I approve turning it.
7. **A test that compares with the loop itself:** for a handful of fixed worlds (ordinary, clock ahead before and after `go-on`, clock behind, young room work of each kind, a live call) `dry-run` first, then a real turn of the loop in the mode `all`; what went is what was said, kind by kind.
8. README line about `dry-run`: the new words.

## In S6b2b (`ERASING=all`)
9. Your case "the room word for a call that is still live" expects both words (approved).
10. The four MINOR of Opus, one commit: **1900** README:64 "Its stored row is not deleted yet" (untrue with `all`); **1901** README:487 "Nothing erases practice requests" against :510 (they are deleted 24 hours after their end; practice calls and attendance are not); **1902** a test that only the exact word `all` switches it on (`ALL`, ` all`, `all,chats` and an empty word refuse the start); **1903** README: with `chats` set back from `all`, chats go on being erased; the container form of the command for `dry-run` as for `check`; the list of what stays names the `account_erasures` row and the kept device hash of a suspended person.

## Faults to plant (each red by an assertion)
the state left out of the late rule and out of the going rule; the hour put back into the going rule; one kind of room work left out; a second time in one count; `clock_ahead` counted without its word; `clock_behind` with counts; `held=` always 0; due and age as in point 3; the exact word test with a loose compare.

## Checks and size
All of `src/safety/erase/**`, config tests, `src/lock-sites*.test.ts`, README readers, typecheck and lint at each of the three heads. I do the full run at the top. About 60 lines in S6b2a1, 150 in S6b2a2, 50 in S6b2b, merges not counted; past half as much again stop and tell me.
At the end: the three full heads with their bases, what changed in each, the table of faults with messages, what you did not run, and the texts for the pull requests brought up to date.

## Added after the Opus review (194fd61a, T-052.144 and 145, both PASS; evidence `e6-s6b2a-r1-opus/`)
11. **S6b2a1, F-T-052-1881 (MINOR, regression):** a database connection cut while `check` or `dry-run` reads ends in a Node stack trace; before it was `erase_failed`. The pool in `main.ts` needs the listener that `createAppPool` has (or use that). Red first: `cut.check.ts`, in this repository's style. Exit 1, `erase_failed`, nothing else on stderr.
12. **S6b2a1, F-T-052-1880** is the same gap as 1920 (point 3), measured with five faults: a2, a3, a4, a5, a7 in `faults.mjs`. All five must turn red.
13. **S6b2a2, F-T-052-1883 (MINOR):** b1 (requests, consents, calls and profiles counted to the stored line, only the chats to `counted_to`) and b3 (`consent_ops` left out of `rows=`) must turn red.
14. **S6b2a2, F-T-052-1884** (README) is part of points 6 and 8; F-T-052-1882 is the same fault as 1922 (point 4).
The reviewer's `dry-worlds.check.ts` and `check-worlds.check.ts` (random worlds against the real loop) are a good last check of your own: run both once at the final heads with `HELD=young LIVE=1`; copy them into your scratch with the Write tool or run them from their place, do not commit them.
15. **S6b2a1, F-T-052-1960 (MINOR, from the Opus look at 9269e00e, T-052.149; evidence `e6-s6b1b-r2-opus/`):** two short cases for the late question with two calls, in `loop-all.test.ts`: (a) a pair past 60 hours whose only call is over and held, beside ANOTHER pair, not yet late, with a free call: no `erase_late`; (b) one pair with a finished held call and a live held one: `erase_late`. Faults: the brackets around the new `OR` lost; a finished held call that excuses the pair's live one.
