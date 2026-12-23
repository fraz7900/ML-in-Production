# T-033 S3d (a saved sign-in is not given up lightly): first quality review at 9449668d

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

This is an ordinary code review of our own mobile app before a merge. The question is reliability: does the app keep its user's sign-in when a network in between answers instead of our server, and does it still notice soon when our server has really ended it?

- Head `9449668d`, checked out; packages installed, shared code built. **Your object is `0b0bbcef..9449668d`**: about 140 lines of app code, 30 of docs, the rest tests. 0b0bbcef is S3c (both reviews passed). No pull request yet (GitHub checks are stopped for a billing reason; not a finding). The size (426 lines) is accepted.
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`): `docs/review-protocol.md`; D-339, D-341, D-342, **D-348**, D-349 in `ship/decisions.md`; in `ship/reports/review-artifacts/T-033/`: the brief `s3d-brief.md` with the approved plan, the text `pr-t033-s3d-body.md`; the findings it closes: `data/reviews/t033-s3c-opus-r2.json` (501 to 503), `t033-s3c-astra-r2.json` (521 to 523), F-T-033-384 in `t033-s3b-opus-r2.json`.

## The rules now
Only our own server's 401, with exactly its error body, ends a sign-in, for every request. Any other 401 fails like a lost connection, and the app asks our server once through the renewal. The body of a 401 is awaited for at most 10 seconds. "Sign in again" erases only on the storage error screen; returning to the app there reads again.

## Judge
1. **What a foreign 401 now does on each path** (it counts as "could not be reached"): accept a call, end a call, room token (it retries), consent switches and "calls off", a block or a report, a friend request, chat, sign-out, registration, the first loads. Is anything shown as failed that may have happened, sent twice, or, worse, left undone without a word (a block, "calls off")?
2. **A sign-in that our server has really ended:** does the app close at once, before the caller sees the answer, as before? What is on the screen while a slow body is awaited? Can another request of the old sign-in slip through in those seconds and do harm?
3. **Asking our server once:** only for the current sign-in, never two at a time, no loop when the network keeps answering 401, within the limits of the renewal (15 s, one hour after a success).
4. **The 10 seconds:** no request hangs longer because of it, above all the end of a call and the sign-out with its five seconds.
5. **501, 502:** closed; nobody stuck; reading again at each return does no harm when the storage keeps failing.
6. **Tests:** those that were turned (list in the text): is each reason right, and is a rule of #200, S3b or S3c no longer held by any test? Do the new ones fail when their line is taken out (samples)?
7. Is the text true, also "there is no longest time" for an app that is open and untouched? Is that acceptable?

Known and accepted: nothing was tried on a phone or behind a real proxy; the event socket reads no status and stays as it is; the answers to D-341 are another task (T-048).

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; changed copies only in this folder's git-ignored `data/`. At most 2 workers, about a minute per run.
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no `rm`. If a plain command is blocked, that step ends and goes under "not verified"; report the code.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave the data of earlier reviewers alone; do not look at the other reviewer's results. No private data to any outside service.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
