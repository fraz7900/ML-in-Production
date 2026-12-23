T-033 S3d: a saved sign-in is not given up lightly (D-348)

Base: `0b0bbcef` (S3c). Branch: `agent/T-033-s3d-keep-sign-in`. App only; no contract, backend, package, text or screen change.

## What changes
- **501.** "Sign in again" erases only on the "couldn't read your saved sign-in" state, not while a read is under way.
- **502.** A return to the app in that state reads again by itself.
- **F-T-033-384.** Only our server's 401 (the exact body `{"error":"unauthorized"}`) ends a sign-in, on every signed-in
  request. `ApiClient` reads the body before it reports anything, for at most 10 seconds. Any other 401 fails the request
  as `network` ("Can't reach Yaarian") and the app asks our server once through the renewal, due or not, under the
  renewal's limits (one at a time; not within 15 s of an unanswered attempt or an hour of a success). The renewal's and
  the sign-out's own answers ask nothing further.
- **503.** The two guards without effect are removed.
- **521, 522, 523.** Three tests tightened (below).
- **425** was done in S3c. `t033-s3b-opus-r3-replies.test.ts` "425 sign-out ..." shows it.

## How soon an ended sign-in ends
At the first signed-in request or renewal whose 401 arrives intact, so as before. If something rewrites a request's 401,
the renewal asks at once (unless held back by the limits above).

The event socket reads no status or close code and never ends a sign-in. With only the socket running, the app learns it
from the next request or the next due renewal (a return to the app, once fewer than 29 days are left: about a day after
the last success). **An app left in front and untouched sends neither, so there is no longest time for it.** This is not
new, and it is written into `client-sync.md` section 6.

## Places that read a 401
`api/client.ts` (the one place that decides now), its hooks in `session/appOwner.ts` and `sync/sessionScope.ts`
(screens, consent, calls), and the renewal and sign-out in `session/authController.ts` (already strict). Calls, consent
and `errorText` only see the client's error. The event socket reads none.

## Effects of "unreachable" instead of "unauthorized"
A foreign 401 is now handled like a lost connection wherever that matters: a consent write and a call accept count as
unconfirmed and are read again, the room token fetch retries within its 10 s budget instead of ending, and a sign-out
drain no longer drops what is left.

## Existing tests turned, and why
The tests that assumed any 401 signs out (found by reading every mocked 401, confirmed by the suite):
- `t033-s3b-opus-r1.test.ts` W1: an ordinary request ended the session on a proxy's or empty 401; now it keeps it.
- `t033-s3b-opus-r3-replies.test.ts`, the table of foreign 401s: the failure had status 401; now `network`, status 0.
- `callApi.test.ts`: the owner heard a 401 before the body was read; now after the body and before the caller's reply.
- `pr200-r5-signout-call.test.ts`, two places: an empty and an `internal` 401 now carry our server's body. They passed
  either way; without the body they would no longer test a 401 of our server.

Turned for 501 and 502:
- `t033-s3c-r1.test.ts` "482, the other order": it expected "Sign in again" during a read to win; now the read does.
- `sessionActions.test.ts`: `startOver` in loading does nothing; `onForeground` in storageError does something.

Tightened:
- 521: case 284 counts registrations where they are called (`test-support/pr200.ts`), not on a path never used.
- 522: the replacement-session timer test asserts that the new account is signed in.
- 523: the slow-restore case taps both out-of-date buttons. For the record, `sessionActions.test.ts` covers every action
  in every state except `screenShown` (the 461 cases in `t033-s3c-r1.test.ts`) and `onForeground` when signed in (the
  `sessionRenew*` tests).

`test-support/pr200.ts` also mirrors the new wiring of `appOwner.ts`.

## Checks
- Red first: part 1, 4 failing; part 2, 9 of the 12 first cases failing (the other 3 describe what already held).
- Mobile: 144 suites, 1897 passed, 10 todo. Typecheck, lint and `bash scripts/check.sh` pass. At most 2 workers.
- Each of nine rules removed in turn makes a test fail.
- Not tried on a phone, against a live backend, or behind a real proxy or hotel network. No CI run (no pull request).

## Size
426 changed lines (360 added, 66 removed): about 140 source, 30 docs, the rest tests.
