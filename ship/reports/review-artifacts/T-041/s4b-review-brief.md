# T-041 S4b and S4b2 (who gets into a call's room, by kind of call): first review

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

Two objects, one review, **two separate verdicts**:
- **S4b:** `72b3d240..c3dec9ee` (about 195 lines of source, 276 of tests). CRITICAL area `rooms/**`.
- **S4b2:** `c3dec9ee..80f16624` (tests only: F-T-041-541 to 544).
The folder stands at `80f1662477…` (contains both), packages installed, shared code built. The base is #206 (`aa65f224`: both reviews passed at 3849048e, then small points that are not reviewed yet) plus S4a (`6c88caa0`, both reviews passed). No pull request yet (GitHub checks are stopped for a billing reason; not a finding).
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`), folder `ship/reports/review-artifacts/T-041/`: the brief `s4b-brief.md`; the design `t041-s4-rooms.md`, sections 2, 5, 7, 8, 9, 11; the texts `pr-s4b-body.md`, `pr-s4b2-body.md`; the author's recording of friend calls `s4b-friend-compare/`. Also `data/reviews/s4a-opus-r1.json`; D-292, D-299, D-302, D-340 in `ship/decisions.md`; `docs/project-map.md`, `docs/threat-model.md`, `docs/review-protocol.md`.

## Judge
1. **Calls between friends:** any change in who gets in, in the reason, its order, the reply, the queries, the locks, the time? The author recorded 64 cases before and after. Check the method (can the recording miss something?) and add cases of your own.
2. **Practice calls:** can anybody get a token or stay in the room although one fact is wrong? Each fact, each person, each stage (token, join, coming back). Facts read after the last lock: is there a way for a block, a switch-off, a restriction or the end of the call to slip in between? What if a row is missing or the statement returns nothing?
3. **Unknown kinds** and a friend call without its friendship: always refused, no default that allows. The two `friendship!` in `calls/routes.ts`: can they ever be reached without a friendship?
4. **What a refused person learns:** the same status, body, headers for every reason; also in time? Do the new log codes hold any id, name or language, and is every code from a fixed list?
5. **The scan for `email_confirmed_at`** now allows one read in `rooms/eligibility.ts`. Does it still find a writer, and any other reader?
6. The differences that the author names (codes `other_session`, `not_accepted` after the planned end; no code for a refused join): right?
7. **S4b2:** are 541 to 544 closed, and is no older check lost?
8. Do tests fail when their line is taken out (samples)? Were existing tests weakened? Are both texts true?

Known, not to be repeated: attendance (S4c), the 30 seconds alone (S4d), ending a running practice call after a block or restriction (S5) are later slices; no server code writes `email_confirmed_at` yet, so every practice token is refused today, on purpose.

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; changed copies only in this folder's git-ignored `data/`. Single test files, at most 2 workers, about a minute per run, your own schema on the local compose Postgres. Repeat a time-out by itself.
- Commands as in D-331: new scratch files with your write tool, full paths, short plain commands; no heredoc, no variable in a redirect, no `rm`. If a plain command is blocked, that step ends and goes under "not verified"; report the code.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave the data of earlier reviewers alone; do not look at the other reviewer's results. No private data to any outside service.
- Results as two JSON files, each `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: both verdicts, findings, what you ran, what you did not verify.
