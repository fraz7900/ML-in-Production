# T-033 S3: the app renews its sign-in and signs out on the server

Branch `agent/T-033-s3-app-session`, from `main`. One PR, about 400 changed lines, tests included. Spec: `tasks/T-033.md`. The server part is #185; this
PR merges after it. Only `projects/yaarian/apps/mobile/**` changes.

Why it matters: there is no account recovery yet. If the app throws away a token that the server still accepts, the person loses the account.

## Behaviour

**The stored expiry is only a hint (F-T-033-4).** Today `SessionStore.load` deletes the session when the stored `expiresAt` has passed on the phone's clock.
That must stop: a lost renewal reply or a wrong clock would lock the person out. The session ends only when the server answers 401, or when the person
signs out. A stored record that cannot be parsed is handled as today.

**Renewal.** `POST /v1/session/renew`, reply `RenewSessionResponse` read like every other reply (unknown fields dropped, D-260).
- When: at start and when the app comes back to the foreground, if fewer than 20 days are left, if the stored expiry has passed, or if it is more than
  31 days ahead (then the phone's clock is wrong). One at a time, and at most one attempt an hour while the app runs. No timer in the background.
- 200: store the new `expiresAt` next to the SAME token, only if that session is still the current one. If the write fails, the session goes on.
- 401: the existing path for a rejected token, with its rule that only the current token counts.
- Anything else (no network, 429, 5xx, an unreadable reply): change nothing, show nothing, try again next time.
- It never blocks the start of the app and never delays a screen.

**Sign-out** (corrected after the read-back):
1. End the session in memory, start the scope's drain and start the erase of the stored session at the same time, as today. The erase never waits for
   the network: if the app is killed during sign-out, the person is not signed in again.
2. The drain includes the call: a call that rings or runs is ended or cancelled and the room is left (F-T-033-25). Today `finish` in `callRuntime.ts` does
   not wait for the hang-up request. It must now resolve when that request has settled, bounded by the scope's existing 5 seconds; the local
   teardown (microphone, room) stays immediate. Change `callRuntime.ts` only, for example by following the runtime's own `act` requests.
3. When the drain has settled or timed out: `DELETE /v1/session` with the token of that session, held in memory, for at most 5 seconds, through a client
   pinned to that token whose 401 does nothing. A 401 is fine: the server has ended it already.
4. If the server could not be reached, the sign-in screen shows, where it shows errors today: "You are signed out on this phone. We could not reach the
   server, so this sign-in stays valid there until it expires." The token is not kept for a retry.
- The handling of a failed erase (`retrySignOut`) stays; a retry repeats only the erase. Its message wins over the one of step 4.
  Pressing sign-out twice sends one request.

**No body and no `content-type`** on either request: the server refuses a body, and a JSON content type without a body gives 400. Test the request
that is really sent.

The token never appears in a log, an error text, a URL or the screen.

## Tests first (red, then green), with the existing fakes and fake clocks; no sleeps

1. A stored session whose expiry has passed is kept, renewed at start, and used; with a 401 it ends; without a network it is kept.
2. Renewal happens under 20 days, not at 21, and again when the expiry is more than 31 days ahead; once for two triggers at the same moment; not twice in an hour.
3. A renewal reply that arrives after sign-out, or after another account has signed in, changes nothing.
4. A wrong reply (missing or mistyped `expiresAt`) changes nothing; an unknown extra field is ignored.
5. Sign-out: the hang-up request settles before the DELETE is sent; the erase does not wait for either; the server hangs (5 seconds), fails, answers 401:
   the stored session is always erased, and the line is shown only when the server was not reached.
6. The sent requests: method, path, token in the `Authorization` header only, no body, no content type.
7. No token in any console output or error.

Then the jest files that import the changed modules, typecheck and lint; independent parts at the same time, at most three at once. CI runs the full suite.

## Limits

No change to `packages/shared`, the server, `NATIVE_CAPTURE_ENABLED`, `calls/liveKitMedia.ts`, `calls/sdkMediaRoom.ts` or `calls/sdkPublication.ts` (#194 is open). In `calls/`, only
`callRuntime.ts` may change, and only as step 2 says. `RequestSpec.method` may gain `DELETE`. No new package, no Gradle, no container.
Weaken no existing assertion; a test that expected the old deletion at the stored expiry may change, and the PR lists it. No delete except your own
git-ignored scratch with `agent-scratch-clean`; no `dcg allow-once` and no way around a dcg block. Nobody pushes to `main`, force-pushes or deletes it.

## Report

`shipctl report T-033 --status done|blocked ...`
with the slice and head SHA. Open the PR (not a draft); do not merge it.
