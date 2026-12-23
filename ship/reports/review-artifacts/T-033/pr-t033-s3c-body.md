fix(mobile): T-033 S3c, one owner of the sign-in for the running app

stacked on T-033 S3b (9ff34574); merge after it. S3b and S3c go to testers only together (D-342).

## Why
Each time the app's screen was built it made a new controller for the sign-in, so what the old one was doing was thrown away or done twice. The worst case (421, 443): the answer to a registration was dropped, the server had the account, and because it allows one account for each installed app, the phone could never register again.

## What changes
- **One owner for the running app** (`session/appOwner.ts`): controller, API client and session scope, one for each `SessionStore`. The app has one store. A screen only shows the owner.
- **A screen that appears** gets the owner. The first one restores the sign-in; a later one counts as a return to the app, so a due renewal is tried, and a saved sign-in that could not be read is read again (461). **A screen that goes** takes only its own listeners and its event socket with it.
- **The controller decides which actions are allowed** (481, 482; table below). Two screens can be there at once and a button can be out of date.
- A second screen with other origins or another fetch on the same store is a mistake of the caller and throws. The owner keeps its own copy of the three compared values (484).
- A registration's sign-in is queued for saving before anybody is told, so a sign-out from inside that notification leaves nothing on the phone (483).
- `stop()` and its rules from S3b are gone, and so is closing the scope at unmount.
- **Sign-out** (425): only a 204 or our server's own 401 (body `unauthorized`) counts as confirmed; anything else shows the known message. The phone's sign-in is erased at once, as before, and the wait for the server stays within five seconds.
- `docs/client-sync.md` sections 1 and 6 follow; the event socket is named as the screen's (485). `docs/call-lifecycle.md` gets a condition for switching calls on, including that without a screen no events arrive (462).

## What an action does in the wrong state
It does nothing: no request, nothing read or written on the phone, the view unchanged. The check is made in the step in which the action starts.

| Action | Reading | Storage error | Signed out | Registering | Erasing | Erase failed | Signed in |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Register (Continue) | – | – | yes | – | – | – | – |
| Sign out | yes | yes | – | – | – | – | yes |
| Sign in again | yes | yes | – | – | – | – | – |
| Try again (read) | – | yes | – | – | – | – | – |
| Try again (erase) | – | – | – | – | – | yes | – |
| A later screen appears | – | reads again | – | – | – | – | renewal if due |
| Return to the app | – | – | – | – | – | – | renewal if due |

The first screen starts the first read. Sign out and Sign in again also work while a read is under way, so that a "Try again" tapped just before does not bring the old sign-in back (482). Sign in again never ends a sign-in that is shown.

## Findings
421, 443: the answer is saved and the next screen is signed in. 422: nothing is closed, a waiting change is still sent. 423: the old text naming Android "back" is gone with the code. 424, 441: one attempt at a time and at most four a minute across screens. 442: the next screen shows the message. 444: Continue is disabled only while the request is really running. 445: both test gaps closed. 425: as above. 461, 462, 481 to 485: as above.

## Limits
- With no screen, a call would go on until a screen returns or the process ends, and a hang-up or block by the other person would not be heard. Calls and capture are off; `call-lifecycle.md` says they stay off until this is settled.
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

Older tests changed because an action is now refused in the wrong state (481):

| Test | Change |
| --- | --- |
| `pr200-r3-d294`, 284 "slow read superseded by registration" (two cases) and 261 G2 | **turned**: a registration can no longer start during the read, so it does nothing, no request is sent and the read decides |
| `pr200-r4-gaps`, C5 | the read is superseded by a sign-out instead of a sign-in; what is asserted is unchanged |
| `sessionRenewCheck`, "a new sign-in does not inherit the old check" | signs out before it registers; assertions unchanged |
| `authController`, `behaviour`, `sessionBinding`, `sessionStore`, `signOutPersistence`, `unknownFields`, `s2AstraGuards` | they registered a controller that had never read the phone; they now load first; assertions unchanged |

Other tests:
- `t033-s3b-astra-r1`, the three 401 cases: one store and one fetch for both screens, and `mounts:[1,2]` is gone because the second screen sends no renewal. "Nobody signed out comes back" is unchanged.
- `pr200-astra-r1`, test 243, the 401 case: a body that never ends is now "not confirmed" (425).
- The r3 reviewer's tests are taken over. R4: the old screen now shows the same scope (it expected none). **R6 is turned**: our server's 401 to a request sent from the first screen ends the session, where it expected "stays signed in". There is one sign-in, and the server has said its token is dead. Replies file: the proxy's 401 to the sign-out now shows the message (425).
- The Astra r2 script is not copied; its cases for 441, 442, 443 and 445 are in `sessionRemount.test.ts`. Its two cases that call `stop()` have no counterpart.
- The S3c reviewers' cases are in `t033-s3c-r1.test.ts`. In the one with a slow restore and overlapping screens, the two buttons are now taken before the third screen appears, because that screen reads again by itself (461); what is asserted is unchanged.
- `sessionActions.test.ts` holds the table above, every action in every state.

## Checks at 0b0bbcef
- Mobile Jest: 143 suites, 1883 passed, 10 todo.
- `npm run typecheck`, `npm run lint`, `bash scripts/check.sh`: pass.
- The Opus reviewer's real-React harness: 31 of 31 pass. The Astra reviewer's cases: 6 of 7 pass as written; the seventh looks for a "Try again" button on a screen that now reads by itself (461).
- Each new guard was removed once, and each removal made tests fail.

## Size
About 230 changed lines of app code and docs. Tests: see the diff; most of the new lines are the reviewers' reproductions and the table.

🤖 Generated with [Claude Code](https://claude.com/claude-code)


## Before the merge (orchestrator)
- Head 0b0bbcef: fresh Opus PASS and fresh Astra PASS (two rounds, one fix pass).
- The price of "Sign in again" (F-T-033-501): tapped on one screen in the same moment as "Try again" on another, it erases a sign-in that could still have been read, and it cannot be brought back. The next slice, S3d, lets it act only where the saved sign-in really cannot be read.
- In sessionRemount.test.ts one "Try again" of the second screen is used, not two (F-T-033-523); sessionActions.test.ts does not cover screenShown and the renewal at a return to the app, which have their own tests.
