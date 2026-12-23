fix(mobile): T-033 S3b, a sleeping phone does not lose its sign-in

stacked on #200 (825d2610); merge after it

## What changes
- **F-T-033-302 (D-330):** a new renewal attempt is allowed when the elapsed clock **or** the phone's date says an hour has passed. The elapsed clock can stand still while the phone sleeps. A date set back cannot block; a date set forward allows one attempt more. Still one attempt at a time, a forced one at every start, none without a session.
- **301:** the 401 of a renewal is acted on from its status, before the body is read.
- **304:** a subscriber that throws on the `loading` view makes `load()` reject (as at 689ddc11), and the next `load()` reads again.
- **321:** `docs/call-lifecycle.md` says the sign-out is sent after the calls have ended or after five seconds, whichever comes first.
- **303, 305, 306, 341:** tests only.

## One existing assertion changed, because D-330 changes D-294
`pr200-r3-d294.test.ts`, test 245: with no elapsed time the date steps -1 h, 0, +1 h, -1 h, 0. It expected 1 attempt in total; it now expects 1, 1, 2, 2, 2. A further step (date 1 h back, elapsed clock 1 h on) expects a third attempt. So, like the old assertion, it fails on a rule that reads the date alone; it also fails on a rule that reads the elapsed clock alone.

## Reviewers' tests
- r4 probe: P1 to P5 are unchanged. P7 asserts the opposite results (every case kept, with the renewal count of a clock that runs all day).
- r4 probe P6 (no `performance` global) is **not** taken over: it fails at 825d2610 and after this change, and no finding names it.
- r4 gaps: unchanged, plus A3 for the root client's 401 in `App.tsx`.
- r5: the 43 sign-out tests, unchanged.

## Checks at 6b15c4a3
- Mobile Jest: 130 suites, 1707 passed, 10 todo.
- `npm run typecheck`, `npm run lint`, `bash scripts/check.sh`: pass.
- Each protected rule was removed one at a time (12 removals); each made tests fail.
- Nothing was run on a phone.

## Size
About 800 changed lines, about 40 of them in app code and 5 in docs; the rest is tests, 377 of them the r5 file.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
