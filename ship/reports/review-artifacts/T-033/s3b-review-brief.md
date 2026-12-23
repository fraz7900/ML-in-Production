# T-033 S3b (a sleeping phone must not lose its sign-in): fresh review at 6b15c4a3

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Head `6b15c4a35f2fd43409c7a8337bf26aec917d7853`, checked out, packages installed, shared code built. **Your object is `825d2610..6b15c4a3`**: 8 files, 801 added lines, of them about 40 in the app, the rest tests taken over from reviewers. 825d2610 is the final head of PR #200, which passed both reviews. No pull request yet (D-308).
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; for tracked files use `git show origin/main:<path>`): `docs/review-protocol.md`; **D-330**, D-289, D-294 in `ship/decisions.md`; the brief `ship/reports/review-artifacts/T-033/s3b-brief.md`; the text of the pull request `ship/reports/review-artifacts/T-033/pr-t033-s3b-body.md`; the findings in `data/reviews/pr200-opus-r4.json`, `pr200-astra-r3.json`, `pr200-opus-r5.json`.

## Judge
1. **302 and the rule D-330 itself:** is there still a way in which a phone in ordinary use loses its account because no renewal was tried in time (sleep, no network at the start, a date that is wrong or changes, a time-zone change, an app that is never closed)? Can the new rule make many attempts in a short time?
2. **301:** the renewal's 401 now counts from the status alone. Can a wrong 401 (proxy, captive portal) sign a person out who would have stayed signed in before? Compare with how every other 401 is handled.
3. **304:** `load()` rejects when a subscriber throws. Is every caller ready for a rejected promise? A second caller that joined the same load?
4. **Tests:** the test for 245 in `pr200-r3-d294.test.ts` was changed from one attempt to two, with a third step. Does it still hold what D-294 wanted, as changed by D-330? Do the tests that were taken over prove the same as the reviewers' originals? P6 was left out: right?
5. Does each new test fail when its line is taken out?
6. Is the text of the pull request, and the sentence for 321 in `docs/call-lifecycle.md`, true?

Size is not a finding (the tests are taken over whole). 208 is backlog.

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; mutations only on copies in this folder's git-ignored `data/`. At most 2 workers, about a minute per run.
- **So that the guard dcg can judge your commands (D-331):** new scratch files with the Write tool, full paths, short plain commands; no heredoc, no variable in a redirect, no program name in a variable. If a plain command is blocked, that step ends and goes under "not verified"; report the code. Nobody uses `dcg allow-once`.
- No commit, push, fetch, install, `sudo`, deletion outside your own scratch, or write outside this folder. Leave the data of earlier reviewers alone.
- GitHub checks are stopped for a billing reason; say so, it is not a finding. No private data to any outside service.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
