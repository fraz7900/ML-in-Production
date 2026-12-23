# T-033 S3e (a block or a report that failed reaches the person): last quality review at 4ab81c1e

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

This is an ordinary code review of our own mobile app before a merge. The question is safety for the person: do they always learn that a block or a report did not go through, and is a block that worked never shown as failed?

- Head `4ab81c1ee950d8c4308568bf46a382a02dd0261f`, checked out; packages installed, shared code built. **Your object is `9449668d..4ab81c1e`** (9449668d is S3d), above all the last pass `a37a6c4d..4ab81c1e`: about 185 lines, 120 of them tests. No pull request yet (GitHub checks are stopped for a billing reason; not a finding). The size is accepted.
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`): `docs/review-protocol.md`, `docs/threat-model.md`; D-345, D-351, D-355, **D-360 and D-367** (the user's answer) in `ship/decisions.md`; in `ship/reports/review-artifacts/T-033/`: the brief of this pass `s3e-fix3-brief.md`, the text `pr-t033-s3e-body.md`; the third review `data/reviews/t033-s3e-opus-r3.json` with its tests in `s3e-opus-r3/`. Whole-app tests need `test-renderer`, which is not a declared package: scratch copy only.
- **Decided by the user, not a finding:** going back does not count as having read the message, so somebody who did read it sees it once more in the box until "Close" or "Try again".
- Agreed earlier: the store belongs to the session and is only in memory; one box for each person; it never covers the button that ends a call; "this person" when the name is not known, never an id. Known and accepted: a report stored twice (588); nothing is left if Android ends the whole app; "Close" on an ended call reads a report's failure at the bottom of a screen that does not scroll (named in the text as open before calls are switched on).

## Judge
1. **Are 641 to 645 closed?** Run the reviewer's tests again ("the plain case" of round 3 expects the old rule).
2. **Does the new rule do harm of its own?** A box that never goes away, or comes back after "Close"; a box about something that has long been settled; two boxes or the same words twice at once; leaving and opening the same chat again; two people; the box while the next chat is open.
3. **642:** can the new report ever hide a failure that the person still needs to know (another person, another screen, a block)?
4. **643:** a late success closes the chat with the blocked person. Can it close a screen that shows somebody else, throw away text that is being written, or act after sign-out?
5. **The words:** true in every case, also when the block is stored? Is any old text left anywhere?
6. Tests: samples of deliberate breakages. Three tests were turned round because of D-360: is everything else they checked still checked? Is the text true?

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; changed copies only in this folder's git-ignored `data/`. At most 2 workers, about a minute per run; independent parts side by side.
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. If a plain command is blocked, that step ends and goes under "not verified"; report the code. Nobody uses `dcg allow-once`.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave the data of earlier reviewers alone, and your own scratch until the orchestrator has copied it. No private data to any outside service. No `.ai-handoff.md`, mem0 or memory files.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
