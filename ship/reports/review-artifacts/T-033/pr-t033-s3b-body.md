fix(mobile): T-033 S3b, a sleeping or offline phone does not lose its sign-in

stacked on #200 (825d2610); merge after it

## What changes
**When a renewal is tried** (D-330, changed by D-335)
- An attempt without a useful answer (no network, time-out, 5xx, a 200 that cannot be read) blocks the next one for **one minute**. A success or a 4xx such as 429 blocks for **one hour** (F-T-033-362).
- A wait is over when the elapsed clock **or** the phone's date says so (302). The elapsed clock can stand still while the phone sleeps.
- A date set back cannot block for good: the elapsed clock still counts, and a last attempt dated more than a day ahead of now is moved to now (361). A correction of up to a day is not reset, so the date clock can be delayed by up to a day. A date set forward allows one attempt more.
- After an attempt without a useful answer the app checks again by itself a second after the minute, while it runs, the person is signed in and the sign-in needs renewing: one pending check, cancelled by a new attempt, a sign-out, a rejected session or a new session.
- The app also tries when its event socket opens (363). A trigger that arrives during an attempt is checked once when the attempt ends (364).
- Unchanged: one attempt at a time, a forced one at every start, none without a session, and an ordinary attempt only with fewer than 20 days left or a date outside the expected range.

**Other**
- 301: the 401 of a renewal is acted on from its status, before the body is read.
- 304, 365: a subscriber that throws on the `loading` view makes `load()` reject, and the app shows the storage error screen with "Try again". `App.tsx` handles the rejection in one place and logs nothing.
- 321: `docs/call-lifecycle.md` says the sign-out is sent after the calls have ended or after five seconds, whichever comes first.
- 303, 305, 306, 341: tests only.

## Limits
- After a 429 or another 4xx the app sets no check: the next try needs a return to the app or the socket opening.
- Nothing runs while the app is closed, and in the background the check may come late.

## Existing assertions and replies changed, because of D-330 and D-335
- `pr200-r3-d294.test.ts`, test 245: with no elapsed time the date steps -1 h, 0, +1 h, -1 h, 0. It expected 1 attempt in total; it now expects 1, 1, 2, 2, 2, and a third after a further step (date 1 h back, elapsed clock 1 h on).
- Tests of the hour rule that answered "offline" or 503 now answer 429, with the same assertions: test 245, `sessionRenewCooldown.test.ts`, the `App.tsx` wiring test in `pr200-approot.test.ts`, and "sends once for two simultaneous triggers" in `sessionRenewSignOut.test.ts`.

## Reviewers' tests
- r4 probe: P1 to P5 unchanged. P7 asserts the opposite results (every case kept, with the renewal count of a clock that runs all day).
- r4 probe P6 (no `performance` global) is **not** taken over: it failed at 825d2610 and at 6b15c4a3, and no finding names it.
- r4 gaps: unchanged, plus A3 for the root client's 401 in `App.tsx`.
- r5: the 43 sign-out tests, unchanged.
- S3b Opus r1: R1, R3, R4 and the rest unchanged, except J1, which now expects `storageError` (365). R2 is unchanged and passes with the pending check.

## Checks at 90e52064
- Mobile Jest: 134 suites, 1746 passed, 10 todo.
- `npm run typecheck`, `npm run lint`, `bash scripts/check.sh`: pass.
- 38 protected rules were removed one at a time; each removal made tests fail.
- Nothing was run on a phone.

## Size
About 1450 changed lines, about 130 of them in app code and 5 in docs; the rest is tests, 377 of them the r5 file.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
