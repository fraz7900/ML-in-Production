# T-041 S7 P2b: joining a practice call (nothing is shown)

Yaarian is a friends-first calling app. The app can now send practice requests and read a practice call (P1, P2a). This slice lets the app's call controller join one, with the right name and the right words at the end. Nobody can reach it: every switch is off.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `ship/reports/review-artifacts/T-041/t041-s7-screens-design.md`: sections 0 point 2, 3 whole ("Reused", "Changed", "Meeting", "The name"), 4 (rows about the call and its end), 6 row P2b, 6.1 rows P2b, 10; `t041-s6-design.md` section 3 ("The token right after accepted", "A call that has ended"); `pr-t041-s7-p2a-body.md`; `data/reviews/t041-s7-p1-opus-r1.json`, `data/reviews/t041-s7-p2a-opus-r1.json` with `s7-p1-opus-r1/`; `pr-t041-s5e-body.md` (the name kept with the call); D-302, D-407, D-444, D-478 in `ship/decisions.md`. In the code: `apps/mobile/src/calls/{CallController,callRuntime,callReads,callApi,callEvidence,callTypes,tokenProvider}.ts`, `viewmodel/callUi.ts`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-opus`. **Branch:** new `agent/T-041-s7-p2b-join` from `788df73f`. `npm run build:shared` in `projects/yaarian` first.

1. **First commit, the open points of the review** (about 60 lines): 2101 (the friend call's row `act` in `unknownFields.test.ts` is back beside the practice row), 2102 (tests for the seven faults), 2111 (the caller's signal reaches `fetch`), 2113 (the stray edit). 2103 and 2112 are not for you.
2. **`CallController.joinPractice(...)`:** makes a slot directly in `joining`, only for a call that `matchesPracticeIdentity` accepts (request, both people), only while the slot is free, else it returns false and touches nothing; never declines a ring.
3. **The token right after `accepted`** may meet 503: the token repeats of today must carry it (4 tries, 10 s). 403 before ever joining: the call has ended, no call screen, the word for "No practice call this time." goes to the caller of `joinPractice`.
4. **The end:** the reasons for the end texts as data (P11 shows them); a 503 to "End" is an end (D-444). **At no end does the app read a profile or the friends.**
5. **The name:** given to `joinPractice`, kept with the runtime like S5e's; the fallback is "Someone", never "Your friend".
6. **Friend calls: every existing test unchanged and green.**
7. Tests: rows P2b in 6.1; for every promise one deliberate fault that turns it red.

About 340 lines with the first commit; past 400 stop and show me the cut (I expect: the first commit with 2, 3; then 4, 5). Count BEFORE you write the last tests. The switches `CALL_ACCEPT_ENABLED`, `CALL_START_ENABLED`, `NATIVE_CAPTURE_ENABLED`, `PRACTICE_SCREENS_ENABLED` are not touched.
**If plan and code contradict each other or a case is open: collect them while reading, then stop once and show me all with options and your recommendation.**

Checks: touched files, all tests of the app once at the end, typecheck, lint, `check.sh`. No backend suite. **Commands:** as in the "Commands" paragraph of `s6a2-brief.md` in the same folder; no heredoc at all, no variable in a redirect; if dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way.
**Text** `data/pr-t041-s7-p2b-body.md` (what this brings for users: nothing yet; what changes; tests and faults; results; limits; what P4 and P6 must keep; no results of reviews; last line `🤖 Generated with [Claude Code](https://claude.com/claude-code)`).
Finish with: head, lines, each point with its test, results, what you are not sure of.
