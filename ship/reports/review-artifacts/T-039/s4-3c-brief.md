# T-039 S4.3c: five small points of the last reviews of #202

You just brought #203 up to date. Branch `agent/T-039-s4-3c-small-points` from `origin/main` (`50b8f35e`), in the folder named in the message; packages installed. Development tools only.

**The findings** (main checkout `/home/fraz79/projects/paseo-trial-repo`): `data/reviews/pr202-opus-r4.json` (F-T-039-261, 262, 263), `data/reviews/pr202-astra-r2.json` (281, and the rest of 228), files beside them in `ship/reports/review-artifacts/T-039/`. Each finding says what goes wrong, how to show it and mostly how to repair it.

1. **262:** `phone-test-livekit.sh`: `check` and `stop` say in one plain line that `node` is missing, and end with their usual error code instead of 127.
2. **263:** `e2e-media.ts`: audio that belongs to no checked connection is an error of the proof, not skipped silently.
3. **281:** a connection that lost its nomination while it is still listed must not look like one that has retired.
4. **228 (rest):** a test that turns red when the check of the live tone is taken out.
5. **261:** the rules that can be taken out without a failing test: a test for each, or, where two rules do the same, take one of them out.

**Rules:** tests first; every point broken once on purpose; no existing test gets weaker. About 200 lines; clearly more: tell me first. **No Docker start and no real LiveKit run:** everything with the fakes that the tests already use. If a point can only be shown with a real LiveKit, write that down instead. Single test files, at most 2 workers; typecheck, `npx tsc -p scripts/tsconfig.json --noEmit`, lint, `bash scripts/check.sh`. Commands as in D-331 (write and edit tools for files, full paths, short plain commands, no `rm`, no heredoc). A blocked git command: report the code and WAIT. No `git fetch`, no install. Push once, when all is green; **no pull request**; text into `data/pr-t039-s4-3c-body.md`, without results of reviews.

First answer in at most eight lines how you do each point; then stop until I reply. At the end: head, lines, which test was red with which breakage, results.
