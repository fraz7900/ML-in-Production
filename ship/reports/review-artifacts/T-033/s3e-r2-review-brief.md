# T-033 S3e (a block or a report that failed reaches the person): second quality review at 6e48b50a

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

This is an ordinary code review of our own mobile app before a merge. The question is safety for the person: do they always learn that a block or a report did not go through, and is a block that worked never shown as failed?

- Head `6e48b50ab6baf201c0cbdead415e85355caea9e4`, checked out; packages installed, shared code built. **Your object is `9449668d..6e48b50a`**, above all the new part `70003b7f..6e48b50a`. 9449668d is S3d. No pull request yet (GitHub checks are stopped for a billing reason; not a finding). The size is accepted.
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`): `docs/review-protocol.md`, `docs/threat-model.md`; D-345, **D-351** in `ship/decisions.md`; in `ship/reports/review-artifacts/T-033/`: the brief `s3e-brief.md`, the text `pr-t033-s3e-body.md`; F-T-033-541 and 542 in `data/reviews/t033-s3d-opus-r1.json`.
- Agreed with the author: the store belongs to the session scope and is only in memory; one box for each person; the box never covers the button that ends a call; with several people the newest and "and N more" or a list; "this person" when the name is not known, never an id; a request that is under way at sign-out still goes out, only its result is ignored.

- **First review** (fresh Opus, FAIL): 581, 582 MAJOR, 583 to 590 MINOR: `data/reviews/t033-s3e-opus-r1.json`, tests `s3e-opus-r1/`; brief of the pass `s3e-fix1-brief.md`. The words are now "NAME may not be blocked. Try again." and "Your report about NAME may not have been sent. Try again."; the server's `block.applied` counts as success. **Judge first:** are 581 to 587, 589 and 590 closed in every order of failure, event, closing of the screen, rebuild and sign-out? 588 (a report stored twice) is backlog for the server. The author names three things that stay ("Still the case" in the text): acceptable?

## Judge
1. **Does the person always learn it?** Block and report from chat, profile and call; the screen closed before, during and after the failure; a time-out; a foreign 401 (S3d: like no connection); 4xx, 5xx, 409, 429; the app in the background; the screen rebuilt (S3c); a hidden chat behind a call.
2. **Never wrong the other way:** a block that worked but whose answer was lost: what does the box say, and what does "Try again" do then? A block that worked must not be called failed without a word that it may have worked. Is "Try again" safe to press twice, and does it send exactly the same request (category, ids) again?
3. **Whose data:** nothing of the box, the name or the report reaches the next account, storage or a log. No id on the screen.
4. **The box:** does it cover the button that ends a call, the ring screen, a keyboard, on a small phone? By the layout code only; say what must be tried on a phone. Can somebody else who looks at the phone read whom the person blocked: is the text discreet enough?
5. **Nothing else changed:** the block during a call still stops the call first; the messages on their own screens are the same; one message, not two (the author names one exception: right?).
6. Tests: 39 broken rules were caught, but the red run before the code was not recorded. Take samples; do the tests see what a person sees?
7. Is the text true? "Calls off" and the consent switch are named as places that need the same before they are switched on.

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; changed copies only in this folder's git-ignored `data/`. At most 2 workers, about a minute per run.
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no `rm`. If a plain command is blocked, that step ends and goes under "not verified"; report the code.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave the data of earlier reviewers alone. No private data to any outside service.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
