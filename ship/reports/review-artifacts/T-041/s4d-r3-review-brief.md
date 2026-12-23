# T-041 S4d (a call with one person in it ends after 30 seconds): last review

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

Two objects, one review, **two separate verdicts**:
- **S4d loop:** `aa65f224..79f53639` (`agent/T-041-s4d-occupancy`), above all the last pass `d6e9ed55..79f53639`. CRITICAL area `rooms/**`.
- **S4d config:** `79f53639..34f9a1d9` (`agent/T-041-s4d-config`): flag, start rule, wiring, stop, README; above all what is new since `8a3c91e3`.

The folder stands at `34f9a1d9` (contains both); packages installed, shared code built. No pull request yet (GitHub checks are stopped for a billing reason; not a finding). The size is accepted.
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`), folder `ship/reports/review-artifacts/T-041/`: the design `t041-s4-rooms.md`, sections **4, 5, 6, 7, 8 (S4d), 11**; the brief of the last pass `s4d-fix2-brief.md`; the text `pr-s4d-body.md`; the findings that led to it: `data/reviews/s4d-astra-r1.json` (861) and `s4d-config-astra-r1.json` (862, 863) with tests in `s4d-astra-r1/`; 881 to 883 in `data/reviews/s4d-opus-r2.json` and `s4d-config-opus-r2.json`. **D-302**, D-305, D-318, D-346, **D-375** in `ship/decisions.md`; `docs/review-protocol.md`, `docs/threat-model.md`.

## The rule
The server asks LiveKit every 3 seconds who is in the room of each accepted call. When there were fewer than two people for 30 seconds without a break, it ends the call. **It must never end a call in which two people are, or were within those 30 seconds.** Being alone begins anew with each person's first arrival, never with a return (843: short returns again and again follow the design and are decided before the app learns to rejoin). An error, a slow answer or no answer is "I do not know".

## Judge
1. **861 closed in every order?** A first allowed join while both, some or no questions fail; before the first question of a call; during a question; two newcomers; a room change; a restart; a newcomer who is allowed in but never appears. Extend the random orders of the reviewers rather than starting anew. **And the other way round:** can the new rule keep a call with one person or nobody alive for longer than the design accepts, once or for ever (somebody who joins again and again under the same identity, or is allowed but never seen)?
2. **881:** asking the longest run last, and counts older than 10 s: can a call starve now that did not before?
3. **882:** the warning at 9 s; is anything ended or reset differently than before?
4. **862:** the loop stops at the very start of `app.close()` and is awaited later; every order of start, close, a slow `onReady`, a request that stays open, a pass that is under way. Can a close now hang or fail that did not before?
5. **863, 883:** are the README and the text true?
6. The author changed the SETUP of two existing tests ("does not end it when the other person's join was just allowed" and "keeps a join that was allowed while LiveKit was being asked"), because their newcomer now restarts the wait by itself: do they still test what they are named for?
7. Do the tests fail when their line is taken out (samples)?
8. Named by the author, judge how serious: an `onReady` hook that runs on beside a close still starts the maintenance, notice and sweep timers (older, on main).

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; changed copies only in this folder's git-ignored `data/`. Single test files, at most 2 workers, about a minute per run, independent parts side by side; your own schema on the shared local Postgres, about 10 connections at most. Repeat a time-out once by itself.
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. If a plain command is blocked, that step ends and goes under "not verified"; report the code. Nobody uses `dcg allow-once`.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave the data of earlier agents alone, and your own scratch until the orchestrator has copied it. No private data to any outside service. No `.ai-handoff.md`, mem0 or memory files.
- Result as JSON, one file for each object: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: both verdicts, findings, what you ran, what you did not verify.
