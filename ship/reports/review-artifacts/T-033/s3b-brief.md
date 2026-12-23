# T-033 S3b: a sleeping phone must not lose its sign-in; small rest of #200

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Branch `agent/T-033-s3b-renew-margin`, created from `825d2610` (the final head of PR #200, which passed both reviews and waits only for GitHub's checks). Folder: the current one (reused; packages are installed). Leave the old files in `data/` alone.
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only): findings `data/reviews/pr200-*.json` (302, 301, 303, 304, 305, 306 in the r4 file, 321 in astra-r3, 341 in opus-r5); D-289, D-294, D-296 and **D-330** in `ship/decisions.md`; tests of the reviewers in `ship/reports/review-artifacts/T-033/` (`pr200-opus-r5/`, `pr200-opus-r4*`; look there first, then in `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/*/data/pr200-opus-r4-tests/`). Spec: `git show origin/main:tasks/T-033.md`; map: `git show origin/main:docs/project-map.md`.

## Why
There is no account recovery. If the app misses the last renewal before a sign-in runs out, the person loses the account. Today "at most one attempt an hour" is counted by a clock that stands still while the phone sleeps, so a phone that is mostly asleep can wait for days.

## Build
1. **302 (first; D-330).** A new attempt is allowed when EITHER clock says that an hour has passed since the last attempt: the elapsed clock as today, OR the phone's date (`now()`). A date that was set back does not block (the elapsed clock still counts); a date that was set forward allows one attempt more, which does no harm (the server allows 10 a minute). Everything else stays: one attempt at a time, a forced one at every start, none without a signed-in session. Correct the comment about "20 days".
   Tests: the reviewer's simulation P7 with the results turned round (kept in every case: 30 days left at 2 awake minutes a day; 1 day left after an offline start at 60 awake minutes a day); date set back by a year; date set forward; many foreground events within a minute give one attempt.
2. **301.** The 401 of a renewal is acted on before its body is read (P1, P2).
3. **304.** If a subscriber throws while `loading` is published, `load()` rejects or recovers as before 689ddc11, and the next `load()` reads again (P5).
4. **303, 305, 306.** Take over the reviewer's tests (A1, B2; C3, C4, C5, C8) and one for the root client's 401 in `App.tsx`. Each must fail when its line is changed.
5. **341.** Copy the 43 tests of `pr200-r5-signout-call.test.ts` to `__tests__/`.
6. **321.** Correct the sentence in `docs/call-lifecycle.md`: the sign-out is sent after the calls have ended or after five seconds, whichever comes first.

Red first, then green. Not in this slice: 208, any screen, `packages/shared/**`, the backend, packages.

## Checks and finish
`npm run typecheck`, `npm run lint`, the mobile tests, `bash scripts/check.sh`. At most 2 workers; other agents use the computer.
Push once, when all is green. Open NO pull request (GitHub starts no checks, D-308); put its text into `data/pr-t033-s3b-body.md`. A blocked command (dcg): do not work around it; report the code and the command, and wait. No `sudo`, no install, no `git fetch`, no deletion except your own scratch with `agent-scratch-clean`. Nobody pushes to `main`.
Finish with a short message: head, what each test proves, results, open points.
