# #205 (T-041 S3a, one live call per person): fresh review at 0e6d2018

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Head `0e6d20180587dbcde1ea88838e00560d4b1cf1cd`, checked out, packages installed, shared code built. It contains the final #197 (`d5ca893a`, which has passed both reviews). **Your object is `d5ca893a..0e6d2018`**: 6 files, 732 added lines, of them about 105 not tests. Critical area (`calls/**`).
- #197 is not merged yet; this PR is merged after it.
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only): `docs/project-map.md`; `docs/review-protocol.md`; D-292, D-318 and D-325 in `ship/decisions.md`; the brief `ship/reports/review-artifacts/T-041/s3a-brief.md`; `git show origin/main:tasks/T-041.md`; the first review `data/reviews/pr205-opus-r1.json` (at 3208f1f2; IDs 381, 382, 401 to 406) with its probes in `ship/reports/review-artifacts/T-041/pr205-opus-r1/`. The text of the PR: `gh pr view 205`.

## Judge
1. **The rule:** can one person ever be in two live calls (ringing or accepted), in any role, whatever happens at the same moment? Create against create, create against accept, against the sweep, against an end, and two friends who ring each other. Does the constraint in migration 027 hold without the check in the code, and the other way round?
2. **What the third person learns:** is the answer for "busy" the same as for "calls switched off" in status, body, headers and time, also in the race? D-292 accepts one known limit; is there another way to find out that a friend is talking?
3. **Locks:** the order against the join check, room cleanup, block, account deletion and the sweep. Any deadlock, any 500?
4. **Migration 027:** on a table with old rows, also rows that already break the rule; how long the table is locked; what happens when it runs twice.
5. **402 to 406 and 382:** fixed, and does each new test fail without its fix? Are tests of #197 weakened in `talk-schema.test.ts` (this branch changes that file)?
6. The rules added to `lock-sites.ts`: do they find a real violation, and do they accept harmless code?
7. Is the text of the PR true?

Known and accepted, not to be repeated: F-T-041-401 (a separate slice, S3c, which has passed both reviews), the limits listed in the PR text, 581.

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; mutations only on copies in this folder's git-ignored `data/`. Single test files, at most 2 workers, not the full suite. Repeat a test that fails under load by itself.
- No commit, push, fetch, install, `sudo`, deletion outside your own scratch, or write outside this folder. A command blocked by dcg: do not work around it; report the code and the command, and wait.
- GitHub checks are stopped for a billing reason (D-308); say so, it is not a finding. No private data to any outside service.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
