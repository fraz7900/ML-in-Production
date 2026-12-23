# T-047 S1 (four backend test files at once on GitHub): fresh review at a46b520c

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Head `a46b520c` (checked out, packages installed, shared code built), base `8b8ba26e`: 3 commits, 3 files, 16 lines added, 4 removed. No pull request yet: GitHub checks are stopped for a billing reason; not a finding.
- The first review (fresh Opus at 81af5c13) failed with one MAJOR, F-T-047-1, and four MINOR; its result: `data/reviews/t047-s1-opus-r1.json`, its tests: `ship/reports/review-artifacts/ci/t047-s1-opus-r1/`, the brief of the fix: `ci-time-s1-fix1-brief.md` in the same `ci/` folder, all in the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`). Also there: `ci-time.md`, `ci-time-s1-brief.md`, `pr-ci-s1-body.md`; D-317, D-329 in `ship/decisions.md`; `docs/review-protocol.md`.
- The author's full run at this head: `/home/fraz79/projects/paseo-trial-repo/data/t047-run5.json` (139 files, 1,512 passed, 10 skipped, 313 s on two cores).

## Judge
1. **F-T-047-1:** does the test in `accept-marker.test.ts` now pass in every legal order, and does it still prove what it proved at the base? Can a push of an EARLIER call (from the first of the two runs, or from another test in the file) arrive late and spoil the comparison, now that the list is emptied before the call is made?
2. **The whole slice:** is any proof lost by 15 s instead of 5 s and 10 s instead of 2.5 s; are all tests still run in CI; do four files at once disturb each other?
3. Is leaving `vitest.config.ts` out of the type check acceptable (F-T-047-4)?
4. Is the text of the pull request true?

The first reviewer has examined point 2 in depth; check its method and take samples instead of repeating it all.

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; scratch only in this folder's git-ignored `data/`. Single test files, at most 2 workers, about a minute per run; not the full suite.
- **So that the guard dcg can judge your commands (D-331):** new scratch files with your write tool, full paths, short plain commands; no heredoc, no variable in a redirect, no program name in a variable. If a plain command is blocked, that step ends and goes under "not verified"; report the code. Nobody uses `dcg allow-once`.
- No commit, push, fetch, install, `sudo`, deletion outside your own scratch, or write outside this folder. Leave the data of earlier reviewers alone. No private data to any outside service.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
