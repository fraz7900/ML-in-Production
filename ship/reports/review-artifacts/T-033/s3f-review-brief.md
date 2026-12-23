# T-033 S3f (a line each for block and report, and three small gaps): first quality review at c7e2ce5b

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

This is an ordinary code review of our own mobile app before a merge. The question is safety for the person: do they always learn that a block or a report did not go through, and is a block that worked never shown as failed?

- Head `c7e2ce5b`, checked out in your folder (branch `agent/T-033-s3f-two-lines`; `git rev-parse HEAD` shows the full number); packages installed, shared code built. The author used the same folder and is finished; leave the branch, three untracked files of the author (`.s3f-tc.log`, `.s3f-lint.log`, `projects/yaarian/apps/mobile/.s3f-keep`) and other files in `data/` as they are. **Your object is `ef354c3e..c7e2ce5b`** (378 added lines, most of them two new test files). `ef354c3e` is S3e, whose last point is with the user (D-387). No pull request yet (GitHub checks are stopped for a billing reason; not a finding). The size is accepted.
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`): `docs/review-protocol.md`, `docs/threat-model.md`; D-345, D-351, D-360, D-379, D-382, D-387 in `ship/decisions.md`; in `ship/reports/review-artifacts/T-033/`: the brief `s3f-brief.md`, the text `pr-t033-s3f-body.md`; the findings it closes: F-T-033-561, 562 in `data/reviews/t033-s3d-astra-r1.json`; 601, 602 in `data/reviews/t033-s3e-astra-r1.json` (tests in `s3e-astra-r1/`); 683 in `data/reviews/t033-s3e-opus-r5.json`. Whole-app tests need `test-renderer`, installed in this folder's `node_modules` though not declared.
- **Accepted, not findings:** going back does not count as having read a message (D-360); 662, 663, 681, 682 (D-379); the box is not announced on iOS (open point of the author).

## Judge
1. **561:** the two lines never take each other's place, in every order of taps and answers, on chat, profile and call; each is cleared only by its own success or a new attempt of its own kind; a successful block still closes the chat. Answers that arrive between two drawings (the lines are kept in a ref and in the state).
2. **Said aloud:** Android's live region (always there, also empty: does an empty line take room or get focus?) and the announcement on iOS: once for each new text, never for an unchanged one, never by a screen that is gone; the same text again after a second failure: should it be heard again?
3. **601 and 602:** closed, with the tests of the reviewer who found them; can an ignored refusal now hide something the person must know (a report that was never accepted)? `block.applied` as before.
4. **562:** registration and the first catalog load: a 401 whose body never comes ends after 10 seconds like a lost connection; a body in time is read as before; nothing changes for requests of a signed-in person.
5. Everything that S3e settled: samples with its whole-app tests. Has any existing screen changed its look or words?
6. Tests: samples of deliberate breakages. Is the text true?

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt. For "status" use only: open, fixed, not-fixed, regressed.
- Change no file in place; changed copies only in `data/<name>` at the root of your folder. At most 2 workers, about a minute per run; independent parts side by side.
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. If a plain command is blocked, that step ends and goes under "not verified"; report the code. Nobody uses `dcg allow-once`.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave your own scratch until the orchestrator has copied it. No private data to any outside service. No `.ai-handoff.md`, mem0 or memory files.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
