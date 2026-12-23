# T-033 S3e (a block or a report that failed reaches the person): last quality review at ef354c3e

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

This is an ordinary code review of our own mobile app before a merge. The question is safety for the person: do they always learn that a block or a report did not go through, and is a block that worked never shown as failed?

- Head `ef354c3e`, checked out (branch `agent/T-033-s3e-failed-safety-notice`; `git rev-parse HEAD` shows the full number); packages installed, shared code built. The authors used the same folder and are finished; leave the branch and other files in `data/` as they are. **Your object is `9449668d..ef354c3e`** (9449668d is S3d), above all the last small pass `4ab81c1e..ef354c3e` (92 added lines, 88 of them tests). No pull request yet (GitHub checks are stopped for a billing reason; not a finding). The size is accepted.
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`): `docs/review-protocol.md`, `docs/threat-model.md`; D-345, D-351, D-355, D-360, D-367, D-370 and **D-379** in `ship/decisions.md`; in `ship/reports/review-artifacts/T-033/`: the briefs of the last two passes `s3e-fix3-brief.md`, `s3e-fix4-brief.md`, the text `pr-t033-s3e-body.md`; the findings before the last pass: `data/reviews/t033-s3e-opus-r4.json` with tests in `s3e-opus-r4/` (they need scratch copies of the app beside them; `test-renderer` is installed in this folder's `node_modules`, though not declared).
- **Decided by the user, not findings:** going back does not count as having read the message, so somebody who did read it sees it once more in the box (D-360). 662 (after going back and opening the chat again, the box still doubts a report that was since sent with another reason) and 663 (the box can come back once after "Close") are accepted as known edges (D-379).
- Agreed earlier: the store belongs to the session and is only in memory; one box for each person; it never covers the button that ends a call; "this person" when the name is not known, never an id. Known and accepted: a report stored twice (588); nothing is left if Android ends the whole app; "Close" on an ended call reads a report's failure at the bottom of a screen that does not scroll (open before calls are switched on).

## Judge
1. **Is 661 closed?** Two messages and two calls of the same person, in every order of answers, from the chat, the profile and the call; "Try again" sends exactly what failed, each with its own message and reason; a report without a message beside one with a message. Does the same message with another reason still take the place of the older one (642)?
2. **Does the narrower rule do harm of its own?** Two lines or two boxes for one person, a box that never goes away, more reports sent than the person asked for.
3. A sample of everything the earlier passes settled (621 to 645) with the reviewers' whole-app tests: still right?
4. The words and the text: true? The tests for calls use the store itself, because no helper puts a call on the report panel: enough while calls are switched off?
5. Tests: samples of deliberate breakages.

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; changed copies only in this folder's git-ignored `data/`. At most 2 workers, about a minute per run; independent parts side by side.
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. If a plain command is blocked, that step ends and goes under "not verified"; report the code. Nobody uses `dcg allow-once`.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave your own scratch until the orchestrator has copied it. No private data to any outside service. No `.ai-handoff.md`, mem0 or memory files.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
