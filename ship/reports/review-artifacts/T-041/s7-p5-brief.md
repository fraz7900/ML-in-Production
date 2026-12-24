# T-041 S7 P5: the state machine of the person who is asked (pure, nothing is shown)

Yaarian is a friends-first calling app. One person asks another for a practice call; the other sees a card with "Yes, start the call" and "Not now". This slice is the thinking part of that second person's app: one pure function, no timer, no network, no screen.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `ship/reports/review-artifacts/T-041/t041-s7-screens-design.md`: sections 1.2, 1.3, **2.2 whole**, 2.3, 3 (table "Meeting", rows about B), 5, 6 row P5, 6.1 rows P5, **10** (the call slot has three values: `free`, `ringing`, `talking`; it describes OTHER calls only, never the call of this request); `t041-s6-design.md` sections 3 and 5 (row `accept`, "Repeated accept"); `pr-t041-s7-p1-body.md`, `pr-t041-s7-p2a-body.md`. In the code: `apps/mobile/src/practice/practiceApi.ts` (`PracticeFailure`), on branch `agent/T-041-s7-p2a-read-practice-call` (788df73f) the practice accept in `calls/callApi.ts`, and for the style the asker's machine that another agent is writing: `git show 19c2066d:projects/yaarian/apps/mobile/src/practice/askMachine.ts` (work in progress).

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus`. `npm run build:shared` in `projects/yaarian` first.

**Two slices from the start** (the asker's machine grew to 560 lines and had to be cut):
- **P5a**, branch `agent/T-041-s7-p5a-cards` from `788df73f`: rules 1, 2, 5, 6: which requests are known, which one is on the card (the oldest first, never replaced under a finger, how many more), "Not now", dismissed, the reads after the length is over, a block, the call slot.
- **P5b**, branch `agent/T-041-s7-p5b-yes` on top: rules 3 and 4: yes with its repeats and its table of answers, "Cancel" after yes, the second phone, joining once.

`practice/answerMachine.ts`: `next(state, input) -> { state, effects }`, new objects, nothing changed in place, every input carries `now`. Use the same words for the same things as the asker's machine; do not import from it (its file is still moving); if a small shared piece would clearly help, name it for later.
Each input that answers something names what it answers. An `unreadable` success after a yes means: the call may exist, so the same yes once more (it gives the same call back), never "not possible".

**Tests:** the rows P5 in 6.1; for every rule one test and one deliberate fault that turns it red; each row of the table in rule 3. Write the tests first where a rule is clear.
**Size:** each about 250 to 300 lines, half tests; past 350 tell me; more than 400: stop and show me the cut. Count BEFORE you write the last tests. Files only under `practice/` and the tests. The switches of T-039 and `PRACTICE_SCREENS_ENABLED` are not touched. `surface.test.ts` first.
**If plan and code contradict each other, or a rule leaves a case open: collect these cases while reading, then stop once and show me all of them with options and your recommendation.**

Checks: touched files, all tests of the app once on P5b's head, typecheck, lint, `check.sh`. No backend suite. **Commands:** as in the "Commands" paragraph of `s6a2-brief.md` in the same folder; no heredoc at all, no variable in a redirect; if dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way.
**Texts** `data/pr-t041-s7-p5a-body.md`, `-p5b-body.md` (what this brings for users: nothing yet; what changes; tests and faults; results; limits; what P6 must keep; no results of reviews; last line `🤖 Generated with [Claude Code](https://claude.com/claude-code)`).
Finish with: heads, lines, each rule with its test, results, what you are not sure of.
