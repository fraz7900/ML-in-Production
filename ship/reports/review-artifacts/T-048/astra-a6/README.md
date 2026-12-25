# A6 review probes

Keep these files together at data/astra-a6 under the worktree root. The harness uses React's reconciler, with mount.ts, world.ts and the screen setup adapted from T-051/h11b-opus-r2. The app and owner are real. The server, time in outage tests, native storage, media, sockets and announcements are controlled. There are no planted edits to app source.

From projects/yaarian/apps/mobile, after building shared, the two gate reproductions run with

    timeout 180 ../../node_modules/.bin/jest --config ../../../../data/astra-a6/jest.config.js --runInBand data/astra-a6/ -t '351 |441 '

Omit the last two arguments to run all 18. The three gate tests are expected red before repair. Nine further red cases illustrate limitations, including deliberately malformed inputs. Six green cases are controls and measurements. probes.log records the run. No scratch dependency installation required.

## 1. Sign-in inventory at f6128ce2

- App.tsx routes the ordinary confirmed question and suspended Yes to AuthController.signOut. The unreadable-storage confirmation calls startOver, which checks storageError and signs out with no known session. eraseStoredSession calls SessionStore.clear. retrySignOut retries the erase after failure. User sign-out clears locally even when DELETE /v1/session fails.
- A signed-in ApiClient rejection passes through rejectedRequest, the session scope or app owner and sessionRejected. Private calls for renewal, status and deletion handle the same error themselves. A current-token 401 unauthorized normally ends access and clears that session. A pending deletion holds it. A doubtful deletion retries, or forgetDeletion processes the held refusal. A successful deleteAccount response through askDeletion clears locally too. An ordinary suspended refusal alone never clears.
- SessionStore.load first replays cleanup. A matching owner, wildcard or invalid stored session can cause deletion. A malformed intent becomes wildcard. The old singular ownerToken is recognised. migrateToDeviceOnly rewrites existing values and sets the marker last. load discards an invalid session, even a valid key with unexpected metadata. Neither stored age nor wall-clock skew alone erases. An exception during read leads to retry, unlike a null returned by native storage.
- AuthController.register runs only while signed out, one at a time for roots sharing the store. Its successful response goes to save. updateExpiry rewrites the current key with a new expiry. The serial queue and generation protect newer saves from old clears. Native persistence is a separate failure boundary. Loss of the install ID can lead to a newly minted ID on the next registration. The backend then sees another installation.
- On the server, sign-out, expiry, replacement and deletion can end the sign-in. The app learns via rejection or the user's own action. A usable key can still be lost without fresh consent through bad disk state or ambiguous JSON. A proxy indistinguishable from the exact server response is outside the app's shape check.

## 2. Suspension

AuthController.suspended stops scope-owned work and preserves the report box. There are two remaining callbacks in 351. No sound or stale list displayed in those tests. If the closing socket's status read is lost, renewal can succeed for a suspended person without learning that fact (352). If already barred, Check again, foreground and successful renewal ask. Nothing schedules a recheck at the end time. An untouched screen can stay indefinitely. An older 403 can re-bar after a lift until active is heard again (known 136). A cold start restores the key without a persisted suspension.

## 3. One installation

The app has no used flag. Backend auth/replace.ts checks status, recent usage and then the specific account value. Profile, sent request, qualifying received request or retained report establish use. Practice needs the profile. An empty account can be replaced silently even on a stale retry. A used successor needs its own yes. A conflicting handle rolls back. After a lost answer the old account may already be closed. A repeated success can replace an empty account again. The same screen silently retains a yes through errors and backgrounding. On a shared phone the question identifies no person, and the app cannot tell whose account it is. The separate roots in phone.test.ts do not share the confirmed value.

## 4. Words

Prefer short concrete statements. For example, “You cannot sign in again. Your friends can still see your profile and send messages. You won’t receive them.” Explain that an unconfirmed sign-out may leave the profile in search for up to a year after the last renewal. The storage warning cannot know a first launch has an account. After a permanent server rejection an erase failure cannot restore valid access. The suspended warning understates loss, the contact slot is empty and the friend-only voice line will be obsolete when practice opens. After a lost replacement reply say that the old account may already be closed. Do not reveal a handle in the question.

## 5. Renewal and outages

On start a saved key gets one attempt. Foreground and socket open use the 364–366 day inclusive window. A successful attempt holds for an hour on either clock, unless socket refusals force a check. This is trigger-driven, not a daily timer. Outside the range, failures can retry after 16 seconds plus response time. The separate socket schedule doubles to 30 seconds. No jitter spreads equal clients. See renew.test.ts 441 and 442 for the stale success and the one-day measurement. Neither the per-account limit nor single flight spreads a whole fleet.
