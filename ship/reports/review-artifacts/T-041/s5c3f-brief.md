# T-041 S5c3f: the small open server points, collected

One small slice on top of S5c3e, so that nothing small stays behind and the Astra review can look at S5c3c to S5c3f in one go. **Tests, the test-side lock scan, comments and documents only: no behaviour of the server changes.**

Branch: new `agent/T-041-s5c3f-small-points` from `ce1edd91` (it holds #206, S3c and all slices of the first group). Folder as before: `t-039-202-review-opus` (your S5c2 branch is pushed; switch).

The findings with their evidence: main checkout, read only, `data/reviews/` (file in brackets). The reviewers' scripts are in `ship/reports/review-artifacts/T-041/`.

1. **1461** (t041-s5c3a-astra-r1): the comment in `rooms/routes.ts` and the test's sentence say that nothing is stored when the sign-in ends during a token request. True only for the last step: a missing room's first step has already stored the mapping (it did so before). Say that; let `rooms-token-signin.test.ts` assert exactly what is true (no token, no expiry).
2. **1462** (same file): the twin tests switch every rate limit off. Only the registration's limit is switched off; the others go to the real method.
3. **1601, 1621, 1622** (pr206-opus-r2, pr206-astra-r2), `lock-sites.ts`: a second UPDATE never lends its state check to the first one (the next `UPDATE calls` is an upper bound again, beside the closing bracket); dollar-quoted text and escaped quotes are skipped when brackets are counted.
4. **1602, 1623** (same files): lines are joined only after an ODD number of backslashes.
   For 3 and 4 the reviewers' statements become cases of the scan's own test; each red first. Keep the scan simple: if a case costs more than a few lines, name it as a known limit in the comment instead and tell me which.
5. **1624** (pr206-astra-r2), `calls-kind.test.ts`: the stored ring time equals the configured one; twice as long must turn it red.
6. **1681** (group-p1-opus-r1): the comments at `attendance.test.ts` (S4c-8) and `rooms/attendance.ts` line 11 say what waits today (not friends' rings any more, S3c gave them their own timer). Let the test watch something that the closing pass can really delay, or drop it if another test already holds that limit; say which.
7. **1682** (same file): the comment at the maintenance pool in `app.ts`: check it against the words of S5c3c and S5c3e; only if something is still missing.
8. **1581, 1582** (t041-s5c3e-opus-r1): the sentences in `docs/finish-on-ineligibility.md`.

About 150 lines; past 200 tell me at that moment. CRITICAL area by its folder. Checks: the touched test files, all lock scans, typecheck, lint, `bash scripts/check.sh`; faults with `--fsModuleCache=false`. No full suite. Look before anything long: `pgrep -af "phone-call-test.ts"` (the user may be testing with two phones on this computer; folder `t-039-201-review-opus` is never touched).
Commands: files with your write tool and full paths; short plain commands; no heredoc, no variable in a redirect, no `rm` or `mv`. A blocked command is reported with its code; nobody uses `dcg allow-once`. Scratch only in `data/<name>`, cleaned at the end with `agent-scratch-clean`. No fetch, no install, no pull request. Push once (ordinary push); nobody pushes to `main`, force-pushes or deletes a branch. Text `data/pr-t041-s5c3f-body.md`, without results of reviews.
Finish with: head, lines, each point with its test, results.
