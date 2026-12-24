# T-047 S5c: a limit is compared with what is LEFT of the budget (the user's decision D-457, question 7a)

The server gives a lock wait only as much time as the request has left. Our tests judge the limit that the server sets. F-T-047-182: they compare it with the WHOLE budget; if the connection from the pool comes 1.1 s late, a server that allows one second too much is not noticed. The user decided to repair this in the S5 line; then both reviewers look at S3, S4 and S5 together.

Branch: new `agent/T-047-s5c-rest-of-budget` from `cbd719b5` (S5b; it holds S3, S4 and S5). Tests and test helpers only.

Read (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): D-452, D-457 in `ship/decisions.md`; `data/reviews/t047-s3-astra-r2.json` (182) and the reviewer's test in `ship/reports/review-artifacts/T-047/s3-astra-r2/`; `data/reviews/t047-s5-opus-r1.json` (301 to 303) and `ship/reports/review-artifacts/T-047/s5-opus-r1/`; `ship/reports/review-artifacts/ci/pr-t047-s5-body.md`.

1. **182** (`recording-pool.ts`, `expectEraLimitsWithin` and its users): each limit is compared with the budget less the time that had surely passed when the limit was set (noted on the test's side when the checkout came back, so a slow computer can only make the check milder by what really passed, never red on a right server). The reviewer's pair with a checkout 1.1 s late: the server that allows one second too much is red, the right server is green. The same without the delay.
2. **302** (`consent-v3-routes.test.ts`, offer expiry): a late reply to COMMIT must not turn the old fault green. Take a comparison that does not hang on a few milliseconds.
3. **303** (same test): a standstill of the test process after the release repeats the round (the helper `watchStandstill` exists) instead of failing right code.
4. **301** (same test): if no lock wait was ever seen, the message says that, and does not blame the computer.

About 90 lines; past 130 tell me. If a point needs a new mechanism, stop and tell me instead.

Checks: the touched test files, each deliberate fault red (`--fsModuleCache=false`), typecheck, lint, `bash scripts/check.sh`; then ten rounds of the touched files under load as you find it described in the S5 text, about a minute per run. **Ask me** before the full backend suite. After switching the folder to this base run `npm run build:shared` in `projects/yaarian` first. Before anything heavy: `pgrep -af "phone-call-test.ts"` (the user may be testing with two phones on this computer: then nothing heavy starts; never touch the folder `t-039-201-review-opus`).

Commands: files with your write tool and full paths; short plain commands, independent ones side by side; no heredoc, no variable in a redirect, no `rm` or `mv`. A blocked command is reported with its code; nobody uses `dcg allow-once`. Scratch only in `data/<name>`, cleaned at the end with `agent-scratch-clean`; files of others in `data/` stay as they are. No fetch, no install, no pull request, no container. Push once (ordinary push); nobody pushes to `main`, force-pushes or deletes a branch. Text `data/pr-t047-s5c-body.md`, without results of reviews.
Finish with: head, lines, each point with its test, results.
