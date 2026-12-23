# T-033 S3d: a saved sign-in is not given up lightly (D-348)

You know this area. First answer in at most eight lines HOW you would do part 2 (where the decision sits, what happens to a request in between), then STOP until I reply.

- New branch `agent/T-033-s3d-keep-sign-in` from `0b0bbcef` (S3c; both reviews passed, it does not change any more).
- In the main checkout: `data/reviews/t033-s3c-opus-r2.json` (501 to 503, with ready lines), `data/reviews/t033-s3c-astra-r2.json` (521 to 523), F-T-033-384 in `data/reviews/t033-s3b-opus-r2.json` and 425 in `t033-s3b-opus-r3.json`; tests in `ship/reports/review-artifacts/T-033/s3c-opus-r2/`. Decisions: D-339, D-341, D-342, D-348.

## Why
A sign-in that the phone gives up is an account lost for good (D-341). Three ways are left in which the app gives it up without need.

## Build
1. **501:** "Sign in again" acts only in the state `storageError`. **502:** a return to the foreground in the state `storageError` reads again by itself (a first read while the phone is still locked can fail). Both with the reviewer's lines; the two tests that expected the opposite are turned, with the reason.
2. **384: every signed-in request, and the event socket.** Today any 401 erases the sign-in, also one from a hotel's network or a proxy in between. New rule: only our own server's 401 (the exact error body, as for the renewal) ends the sign-in. Any other 401 is an ordinary failed request ("could not be reached" or what that screen shows today for it), and the app asks our server itself once, through the renewal, whether the sign-in still holds, under the renewal's own limits. A sign-in that our server has really ended must still end soon: say how soon.
   Look at every place that reads a 401: the client, the scope's client, the socket's closing codes, the call and consent paths. A list of these places goes into your answer above.
3. **503, 521 to 523:** the two guards without effect go or get a test; the three points about tests and text.

Not in this slice: the warning before "Sign out" and all other answers to D-341 (the user has not answered yet), new texts or screens, `packages/shared/**`, the backend, packages. About 300 lines; if it becomes more, tell me.

## Checks and finish
Red first, then green. Typecheck, lint, mobile tests, `bash scripts/check.sh`; at most 2 workers. Push once; no pull request; text into `data/pr-t033-s3d-body.md`. Commands as in D-331 (no heredoc, also not for edits; no variable in a redirect; no `rm` or `mv`). A blocked git command: report the code and wait. No `git fetch`, no install. Finish with a short message: head, results, open points.
