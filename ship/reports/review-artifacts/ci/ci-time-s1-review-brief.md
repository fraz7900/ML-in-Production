# T-047 S1 (four backend test files at once on GitHub): fresh review at 81af5c13

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Head `81af5c13aa3a67b571f4125a2d85be316e1a635b`, base `8b8ba26e` (origin/main). Two commits, 3 files, 16 lines. No pull request yet: GitHub checks are stopped for a billing reason (D-308); not a finding.
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only): `docs/review-protocol.md`; D-317 and D-329 in `ship/decisions.md`; `ship/reports/review-artifacts/ci/ci-time.md` (sections 1, 3, 5, 7), `ci-time-s1-brief.md`, `pr-ci-s1-body.md`, `t047-probe-503.log`. The author's raw logs: `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/t047-*`.

## Judge
1. **Is any proof lost?** The default limit goes from 5 s to 15 s. Is there a test whose only proof is that something ends within the default limit? Do not take the author's list on trust; search yourself. Same for the two limits in `app.test.ts` (2.5 s to 10 s).
2. **Are all tests still run?** Compare the author's lists of tests before and after. Does every way in which CI starts the suite read the new file, and does nothing else in the monorepo pick it up?
3. **Is the change in `accept-marker.test.ts` right**, or does it hide a fault in the server? Which race was it, and can a real person meet it?
4. **Do four files at once disturb each other?** Shared things: Postgres (100 connections), Redis keys, ports, LiveKit rooms, files in `/tmp`, environment variables, the clock. Look for tests that would fail or, worse, pass wrongly because of a neighbour.
5. **The one 503** in `consent-notice.test.ts:94` (D-329): do you agree that load explains it? Is keeping the test strict right?
6. Is the text of the pull request true?

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; scratch only in this folder's git-ignored `data/`. **Do not start the full backend suite**; ask me first if you need it. Single test files with at most 2 workers are fine.
- No commit, push, fetch, install, `sudo`, deletion outside your own scratch, or write outside this folder. A command blocked by dcg: do not work around it; report the code and the command, and wait.
- No private data to any outside service.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
