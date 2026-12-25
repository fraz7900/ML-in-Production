# T-053 S1a: a suspended person keeps the sign-in (server half of F-T-033-207)

**CRITICAL** (`auth/**`). Branch `agent/T-053-s1a-suspended-keeps-key` from `650adb59`.

The server answered 401 to a suspended or banned account. The app reads our own 401 as "this key is dead" and erases it, so a suspension of a day cost the person the account for good.

## What changes
- `authenticate()` reads the account status in the same single query. A valid key of a suspended or banned account gets 403 `{"error":"suspended"}`. A wrong, ended or run-out key and a closed account get 401 as before.
- `POST /v1/session/renew` and `DELETE /v1/session` stay open to a suspended or banned account. Nothing else does.
- `auth/barred.ts`: a later 401 in a signed-in request is checked once more, in one place (the error handler). 401 leaves only if the session is gone or run out, or the account is closed. Suspended or banned: 403. Active again, or not to be read: 503. The places that throw 401 are not changed.
- Only the two HTTP ways into the sign-in mark a request for that second look, so nobody learns a status by guessing keys.
- README: what 401 and 403 mean, no suspension by SQL yet (D-491), and what a rollback costs.

## What an app sees
- **WebSocket:** a suspended account is refused at the upgrade (403, was 401), and an open socket is closed with 1008 as before. The app cannot read why, reconnects with growing pauses and keeps its key.
- **Limit until contract S0:** `CallConsentConfirmErrorCode` does not list `suspended`. A suspended account that calls `POST /v2/friendships/:id/call-consent/confirm` gets 403 `suspended`, which today's app shows as a general error. It keeps the key.
- Other people see nothing new. The log has the fixed word `suspended` and no id.

## Old expectations that changed, and why each new answer is right
| Test | Was → is | Why |
| --- | --- | --- |
| `backend.test.ts`, profile of a suspended or banned account | `unauthorized` → `suspended` | the sign-in itself now says it |
| `backend.test.ts`, token of a suspended account | 401 → 403 | a 401 would erase the key |
| `call-refs-reports.test.ts`, suspended reporter | 401 → 403 | the same |
| `calls-end-neutral.test.ts`, the next token request of the suspended person | 401 → 403 | the session still exists, so it is not over |
| `pr185-opus.test.ts` D, request after a suspension | 401 → 403 | the same |
| `session-deadline.test.ts` A8, suspended | 401 → 403 | the same; malformed and expired stay 401 |
| `session-routes.test.ts` 6, renewal while suspended or banned | 401, expiry unchanged → 200, expiry moves | renewal is allowed, or the key runs out during a suspension |
| `talk/end.test.ts`, suspended while the action waited | 401 → 403 | signed out and run out stay 401 |
| `talk/settings.test.ts`, suspended caller | 401 → 403 | the same as the sign-in |
| `talk/settings.test.ts`, suspended while the write waited (its title said "closed") | 401 → 403 | the account is suspended in this test, not closed; title corrected |
| `talk/whole-way.test.ts`, yes by a suspended person | 401 `unauthorized` → 403 `suspended` | the request still makes no call |

Also in tests only: `lost-connection.test.ts` gives its hand-made session a `status`, and `test-log-lines.ts` gets `text()`.

## Tests
- `auth/suspended.test.ts` (new, 118): a scan of the sources finds every place that can answer 401, and fails when one has no case. 22 places run five times each (suspended, active again, not to be read, closed, signed out at the second look), with the stack showing that the reply came from that place. Renewal's two places can only be reached by a session that ends or runs out. The socket and the sign-in have their own tests.
- Red first: before the change 69 of the first 101 cases failed; the others already answered 401.
- 13 deliberate faults, one per promise, each turned the new tests red. Smallest: "a closed account passes the sign-in", 1 failure.
- typecheck, lint, `check.sh` and `test:e2e` pass. Full backend suite, run once with no other: 183 files passed, 1 skipped; 2657 tests passed, 10 skipped.

## Size
391 lines added, 34 removed, of which about 40 product lines. This is above the estimate of 330: the added part stays under 400, added plus removed does not.

## Not here
The status route and the app's half (S1b and later). No change in `packages/shared` or in the app.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
