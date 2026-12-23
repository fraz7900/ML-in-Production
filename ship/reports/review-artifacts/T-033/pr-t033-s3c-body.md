fix(mobile): T-033 S3c, one owner of the sign-in for the running app

stacked on T-033 S3b (9ff34574); merge after it. S3b and S3c go to testers only together (D-342).

## Why
Each time the app's screen was built it made a new controller for the sign-in, so what the old one was doing was thrown away or done twice. The worst case (421, 443): the answer to a registration was dropped, the server had the account, and because it allows one account for each installed app, the phone could never register again.

## What changes
- **One owner for the running app** (`session/appOwner.ts`): controller, API client and session scope, one for each `SessionStore`. The app has one store. A screen only shows the owner.
- **A screen that appears** gets the owner. The first one restores the sign-in; a later one counts as a return to the app, so a due renewal is tried. **A screen that goes** takes only its own listeners and its event socket with it.
- A second screen with other origins or another fetch on the same store is a mistake of the caller and throws.
- `stop()` and its rules from S3b are gone, and so is closing the scope at unmount.
- **Sign-out** (425): only a 204 or our server's own 401 (body `unauthorized`) counts as confirmed; anything else shows the known message. The phone's sign-in is erased at once, as before, and the wait for the server stays within five seconds.
- `docs/client-sync.md` sections 1 and 6 follow. `docs/call-lifecycle.md` gets a condition for switching calls on.

## Findings
421, 443: the answer is saved and the next screen is signed in. 422: nothing is closed, a waiting change is still sent. 423: the old text naming Android "back" is gone with the code. 424, 441: one attempt at a time and at most four a minute across screens. 442: the next screen shows the message. 444: Continue is disabled only while the request is really running. 445: both test gaps closed. 425: as above.

## Limits
- With no screen, a call would go on until a screen returns or the process ends. Calls and capture are off; `call-lifecycle.md` says they stay off until this is settled.
- A request under way is still lost if the app's process ends.
- Registration has no deadline of its own, so Continue stays disabled as long as the request runs.
- 446 (follows D-339): a visit that ends before the next check, 16 seconds after a failed attempt or about 26 after a time-out, renews nothing.
- A 401 to an ordinary request sent from an earlier screen ends the session, as it would without a rebuild.
- Not tried on a phone.

## Tests removed or turned
`sessionRemount.test.ts` held S3b's way of building the app and is rewritten.

| Test at 9ff34574 | Now | Reason |
| --- | --- | --- |
| a renewal under way at the stop: its late success / 401 changes nothing | removed | no `stop()`; replaced by "signed out, then a second screen, then the old answer arrives" (four cases) |
| stopped: no check is left waiting and no trigger does anything | removed | no `stop()`; the owner keeps running with no screen |
| a new load() makes a stopped controller usable again | removed | no `stop()` |
| load, stop and load at once: signed in with one attempt | removed | no `stop()`; "a second screen sends no second renewal" covers one attempt |
| a restore under way at the stop opens no session | removed | the restore now ends normally |
| a 401 for a renewal sent before the stop changes nothing, also after a new load() | removed | no `stop()` |
| a registration stopped before it is sent is not sent | removed | no `stop()` |
| a registration that fails after the stop shows no error | turned | the next screen shows the failure |
| a registration that answers after the unmount saves nothing | turned | it is saved, because the server has already made the account |
| the unmount closes the session it opened, and a late 401 of its client erases nothing | turned | the scope stays open (422); for the 401 see R6 below |
| an unmount during a sign-out leaves the drain to finish | removed | the unmount touches no scope; 442 covers the sign-out across screens |
| every mount of the app uses the same session store | kept | |

Other tests:
- `t033-s3b-astra-r1`, the three 401 cases: one store and one fetch for both screens, and `mounts:[1,2]` is gone because the second screen sends no renewal. "Nobody signed out comes back" is unchanged.
- `pr200-astra-r1`, test 243, the 401 case: a body that never ends is now "not confirmed" (425).
- The r3 reviewer's tests are taken over. R4: the old screen now shows the same scope (it expected none). **R6 is turned**: our server's 401 to a request sent from the first screen ends the session, where it expected "stays signed in". There is one sign-in, and the server has said its token is dead. Replies file: the proxy's 401 to the sign-out now shows the message (425).
- The Astra r2 script is not copied; its cases for 441, 442, 443 and 445 are in `sessionRemount.test.ts`. Its two cases that call `stop()` have no counterpart.

## Checks at 5c169262
- Mobile Jest: 141 suites, 1824 passed, 10 todo.
- `npm run typecheck`, `npm run lint`, `bash scripts/check.sh`: pass.
- 15 rules of this slice were removed one at a time; each removal made tests fail.

## Size
About 190 changed lines of app code and docs. Tests: about 740 lines changed, 381 of them the reviewer's two files.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
