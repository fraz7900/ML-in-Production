# T-033 S3c: one owner of the sign-in for the whole running app (D-342)

You know this area. Before you build, answer in at most ten lines HOW you would do it (who creates the owner, what a mount and an unmount do, how tests get their own), then STOP until I reply.

- New branch `agent/T-033-s3c-one-owner` from `9ff34574` (S3b, both final reviews passed; it does not change any more).
- Findings: `data/reviews/t033-s3b-opus-r3.json` (421 to 425) and `data/reviews/t033-s3b-astra-r2.json` (441 to 446); tests: `ship/reports/review-artifacts/T-033/s3b-opus-r3-tests/` and `s3b-astra-r2/` (all in the main checkout). Decisions: D-338, D-339, D-341, D-342.

## Why
Each time the app's screen is built, it makes a new controller for the sign-in. What the old one was doing is thrown away or done twice. The worst case (421 / 443): the answer to a registration is dropped, the server has the account, and because it allows one account for each installed app, this phone can never register again.

## Build
1. The controller (with session scope and API client, as far as they belong to it) lives as long as the running app, not as long as the screen. A screen only shows it. So a registration, a sign-out and a renewal that are under way end normally, whoever is looking, and nothing runs twice. `stop()` and its rules from S3b become simpler or go; say which.
2. The findings follow from that and get tests: 421 / 443 (registration answered while no screen is there: the next screen is signed in), 442 (the "not confirmed" message is seen on the next screen), 424 / 441 (never two renewals at once, at most four a minute, also across six rebuilds), 444 (no button that stays disabled), 445 (both test gaps).
3. **422:** a rebuilt screen closes nothing that is still to be sent (calls switched off for a friend). `docs/client-sync.md` stays true.
4. **425:** at sign-out only our own server's 401 or a 204 counts as confirmed; any other answer shows the known message.
5. The scenarios of D-338 stay green (the old copy never brings back a signed-out person), and so do all tests of S3b. If one of them tests only the old way of building it, tell me before you change it.

Not in this slice: 401 for all other requests (own slice), the questions of D-341, new screens or texts, `packages/shared/**`, the backend, packages. About 400 lines without tests that are taken over; if it becomes more, stop and tell me.

## Checks and finish
Typecheck, lint, mobile tests, `bash scripts/check.sh`; at most 2 workers. Push once; no pull request; its text into `data/pr-t033-s3c-body.md`. Commands as in D-331 (no heredoc, no variable in a redirect, no `rm`). A blocked git command: report the code and wait. No `git fetch`, no install. Finish with a short message: head, results, open points.
