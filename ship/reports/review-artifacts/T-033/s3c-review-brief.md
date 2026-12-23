# T-033 S3c (one owner of the sign-in for the whole running app): first quality review at 5c169262

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

This is an ordinary code review of our own mobile app before a merge. The question is reliability: when the app's screen is taken down and built again, do registration, sign-out and renewal go on correctly, once and only once?

- Head `5c169262`, checked out; packages installed, shared code built. **Your object is `9ff34574..5c169262`**: about 190 lines of app code and docs, the rest tests. 9ff34574 is S3b, which passed both final reviews. No pull request yet (GitHub checks are stopped for a billing reason; not a finding).
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`): `docs/review-protocol.md`; D-338, D-339, D-341, **D-342** in `ship/decisions.md`; in `ship/reports/review-artifacts/T-033/`: the brief `s3c-brief.md`, the text `pr-t033-s3c-body.md`; the findings it closes: `data/reviews/t033-s3b-opus-r3.json` (421 to 425), `data/reviews/t033-s3b-astra-r2.json` (441 to 446).

## The idea
Before, each screen made its own controller, API client and session scope. Now they are made once for each session store, and the app has one store; a screen only shows them. `stop()` from S3b is gone.

## Judge
1. **Screen gone and back**, at every moment: while registering, signing out, renewing, loading, while the storage is slow or fails. Is the next screen always right, and does each request go out once? Several screens at the same time (React may build the next one before it takes the old one down)?
2. **D-338 again:** can a signed-out person's sign-in come back, or a new account be overwritten, now that `stop()` is gone?
3. **The first load:** who starts it, what happens if it fails, "Try again", and a screen that comes back after hours (a due renewal must be tried).
4. **Leftovers:** listeners, timers, the socket, memory: does anything pile up over many rebuilds? Is a different server address or fetch refused clearly?
5. **425:** at sign-out only a 204 or our own server's 401 counts as confirmed. The phone's own sign-in is still erased at once, and the wait stays within five seconds?
6. **422:** a change that still has to be sent (calls switched off for a friend) is sent although the screen is gone.
7. **Tests that were removed or turned** (list in the text): is each reason right? In particular R6: a real 401 of our server to a request of the first screen now ends the sign-in that both screens share. Do the new tests fail when their line is taken out (samples)?
8. Are the text of the pull request and the docs true?

Known and accepted: a live call without a screen (calls are off; `docs/call-lifecycle.md` names it as a condition); 446; every other request ends the session on any 401 (own slice later); nothing was tried on a phone.

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; changed copies only in this folder's git-ignored `data/`. At most 2 workers, about a minute per run.
- Commands as in D-331: new scratch files with your write tool, full paths, short plain commands; no heredoc, no variable in a redirect, no `rm`. If a plain command is blocked, that step ends and goes under "not verified"; report the code.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave the data of earlier reviewers alone; do not look at the other reviewer's results. No private data to any outside service.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
