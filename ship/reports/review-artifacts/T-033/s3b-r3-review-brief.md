# T-033 S3b (the app keeps its user signed in): final quality review at 9ff34574

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

This is an ordinary code review of our own mobile app before a merge. The question is reliability: does the app extend its own user's sign-in in time, and does it behave correctly around sign-out and restart?

- Head `9ff34574`, checked out; packages are installed and the shared code is built. **Your object is `825d2610..9ff34574`**: about 180 lines of app code and docs, the rest tests. 825d2610 is the final head of PR #200, which passed both reviews. No pull request yet (GitHub checks are stopped for a billing reason; not a finding).
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`): `docs/review-protocol.md`; **D-338 and D-339** (final rules), D-330, D-335, D-336 (earlier) in `ship/decisions.md`; in `ship/reports/review-artifacts/T-033/`: the brief of this pass `s3b-fix2-brief.md`, the text `pr-t033-s3b-body.md`; earlier reviews `data/reviews/t033-s3b-opus-r1.json` and `t033-s3b-opus-r2.json` (361 to 365, 381 to 385).

## The rules now
Renew when fewer than 29 days are left. After a success the next attempt waits an hour; after any other answer, or none, 15 seconds, and the app checks again by itself (one waiting check). A 401 to a renewal ends the sign-in only when the body is our own server's error. When the app's screen is taken down and built again in the same running app, the old copy does nothing any more; there is one session store for the whole app.

## Judge
1. **Screen taken down and built again** (Android "back" and open again; React running effects twice in development): can the old copy still change anything, in memory or in the phone's storage? Does the new copy always work? What about a sign-out, a registration or a renewal that is under way at that moment? The builder says that a registration answered after the screen is gone is dropped and its handle stays taken: how likely, and is it acceptable?
2. **Ordinary use:** is there still an everyday situation in which the sign-in runs out although the person used the app in time?
3. **Number of attempts:** never two at once; at most four a minute in an outage; a phone with a wrong date renews once an hour (the builder's point 4): acceptable?
4. **The 401 rule for the renewal:** right in both directions? A sign-in that our server has really ended must still end in the app soon.
5. **Tests:** which existing or reviewers' tests were changed, and do they still hold what matters? Do the new ones fail when their line is taken out (samples)?
6. Is the text of the pull request true, and are its limits complete?

Known and accepted: every other signed-in request ends the session on any 401 (own slice later); case 403 of the earlier review (a clock that was hours ahead and is corrected, on iOS); nothing runs while the app is closed; more than 30 days away ends the sign-in (D-341).

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; changed copies only in this folder's git-ignored `data/`. At most 2 workers, about a minute per run.
- Commands as in D-331: new scratch files with your write tool, full paths, short plain commands; no heredoc, no variable in a redirect, no `rm`. If a plain command is blocked, that step ends and goes under "not verified"; report the code.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave the data of earlier reviewers alone. No private data to any outside service.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
