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

## Taken over by a new agent (the first one's account reached its limit before it changed anything)
The approved plan for part 2, from the agent who built S3b and S3c:
1. The decision sits in `ApiClient` only: on a 401 to a signed-in request, read the body first. Exactly `{"error":"unauthorized"}` calls `onUnauthorized` as today, before the caller gets the reply, so the scope still closes first.
2. Any other 401 signs nobody out. The request fails as `network` ("Can't reach Yaarian"). A second hook tells the controller, which renews now for the current token, even if not yet due, one at a time, under the same 15 s and 1 h limits.
3. In between the request stays open while the body is read, **at most 10 seconds**, then it fails as `network`. No request may hang on it, above all not the end of a call and the sign-out.
4. How soon a really ended sign-in ends: at the first 401 with our body, so at once as today; if something in between rewrites it, at the first request or renewal that gets through intact.
5. Places that read the status today: `api/client.ts` (both reply paths), then its hooks: the root client in `src/session/appOwner.ts` and the scope's client in `src/sync/sessionScope.ts`, which carries the screens, consent and calls.
6. Already strict: renewal and sign-out in `authController.ts`. Calls, consent and `errorText` only see the client's error.
7. The event socket reads no status or close code and cannot erase a sign-in; it stays as it is. Write into the docs how the app learns that our server has ended the sign-in when only the socket runs (next renewal or request), with the longest time.
8. To turn, with the reason in the name: `callApi.test.ts` "reports a 401 to the owner before the response body is read", and the matching sentence in `docs/call-lifecycle.md`.
Also: "exactly" means that an extra field makes it a foreign body; one test compares with the server's real 401 body from the contract (`@yaarian/shared`), not with a copy of the text.
