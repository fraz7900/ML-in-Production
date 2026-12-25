# T-041 S7 P8c: my switch "practice requests" in Settings

Branch `agent/T-041-s7-p8c-requests-switch`, head `45b495f5`. Its first commit `c266cd4e` is the ordinary merge of `10c9219c` (the server part) into P6d `f185764e`, nothing else in it; from here the branch is the joined trunk of app and server. The practice screens stay switched off.

## What this brings for users
In Settings a person can decide not to be asked for practice calls: "Others can ask you for a practice call. Friends can still call you when this is off."

## Changes (app)
- `practiceApi`: `ownState` returns the state and `requestsOn`; a reply without it (an older server) is unknown. New `setRequests`, a `PUT /v1/me/practice`.
- `ownState`: keeps both, and saves one change at a time. The new position shows while it is out. A failure puts it back; without a usable answer the state is read and the server's word shown. The reply to a change outnumbers every read sent before it came.
- `PracticeRequestsSwitch` in `SettingsHome`: there with `ready` and `email_not_confirmed` once the position is known; not with `practice_off`. A failure shows today's text for it.
- A card that is up is not touched.

## Tests and faults
- New `practiceRequestsSwitch.test.ts`; one case in `practiceScope.test.ts` for the card. Stand-ins of other tests got the new method and field; no test was weakened.
- 24 deliberate faults, one at a time, each turns a test red.

## Results
- App: 201 suites, 2947 passed, 10 todo.
- Shared package: 377 passed, typecheck clean. Backend: `talk/settings.test.ts` 9 passed, typecheck clean. No full backend suite, as asked.
- App `tsc` and `eslint`, `scripts/check.sh`: pass.

## Limits
- Not yet reachable in the app: `SignedInApp` does not pass the practice object to `SettingsHome`. That is the small commit that waits for P7b.
- A failure text goes if Settings is left while the change is out; the switch then shows the server's position.
- Size: about 430 changed lines without the merge, past the 260 asked; about 160 are source.
- No phone; the app was not run against the merged server.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
