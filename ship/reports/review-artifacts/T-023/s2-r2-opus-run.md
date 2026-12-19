# T-023 slice 2, round-2 Opus delta review: run log

Head reviewed: 55792469dc566f130688ff44589b1c90e5d50497 (PR #59 head, unchanged). Fix diff: cdf81b2..5579246.

## Gate commands (from projects/yaarian, lockfile only)
- `npm ci --ignore-scripts` (npm cache in the worktree's git-ignored data/): ok, lockfile and package.json unchanged by the fix diff.
- `npm run typecheck`: ok. `npm run lint`: ok.
- `YAARIAN_DB_TESTS=1 npm run test:m1` (shared stack, not restarted): exit 0; mobile `Test Suites: 37 passed, 37 total; Tests: 10 todo, 291 passed, 301 total`.

## Tests weakened or deleted
- `git diff cdf81b2..HEAD --name-status`: tests only Added (s2Astra{Guards,Scope,Storage,Ui}, s2Fix1Guards); 0 removed lines in __tests__.
- The four s2Astra*.test.ts files are byte-identical to the round-1 Astra reproductions.
- test-support/scopeHarness.ts: `scope()` now returns the scope captured at sign-in instead of `owner.current()`. Same object in every existing use (the owner now drops a closed scope); no assertion weakened.

## New tests at cdf81b2 (src/test-support from cdf81b2, tests from HEAD; s2-r2-opus-jest.config.js, R2_TREE=base)
fail: 304, 305 (scope), 306 (scope), 305 (ui), 306 (ui), 309, 301, 302, 303 (9 failing, as the PR says)
pass (guards for test gaps, expected to pass at base): 307, 308 x3, s2Fix1Guards x6
At HEAD: 19/19 pass.

## Mutation check at HEAD (s2-r2-opus-mutants.py; one textual mutant at a time on a scratch copy)
| mutant (round-1 id) | killed by |
|---|---|
| load-no-open (202) | yes (s2Fix1Guards) |
| finish-takes-intents (205) | yes |
| finish-takes-hints (205) | NO: survives s2Fix1Guards; killed by s2-r2-opus-repro.test.ts "F-T-023-205 (residual)" |
| late-read-applied (205) | yes |
| no-survivor-exclusion (206) | yes |
| survivor-quiet-listed (206) | yes |
| 401-no-close (201/307) | yes (s2AstraGuards) |
| emit-during-finish (304) | yes (s2AstraScope) |
| cached-snapshot (305) | yes (3 tests) |
| no-view-count (306) | yes (2 tests) |
| unknown-token-keeps-old-owners (301) | yes |
| no-read-retry (303) | yes |
| onClose-not-releasing (309) | yes |
Not re-run by this reviewer: sessionkey-owns-only (206), close-keeps-desired (205); a follow-up heredoc runner for them was blocked by dcg (code 860011) and not worked around.

## Round-1 Opus repro (s2-opus-repro.test.ts) at HEAD
R1 (201) pass, R2 (202) pass, R3 (203) FAIL (restores account A): 203 is still open (pre-existing, skipped by the author).

## New defect F-T-023-401 (s2-r2-opus-repro.test.ts)
- At HEAD: FAIL (`Expected: "signedIn"`, `Received: "signedOut"`: the later account C's saved session is erased on restart).
- At cdf81b2: PASS.
- Candidate fix checked on a scratch copy: in the UNREADABLE branch of `mergeIntoRecord`, list the stored token when it is readable
  (`owners = stored === undefined ? [] : unique([ending.sessionToken, stored])`). With it the whole mobile suite passes
  (291 passed, 10 todo; generatedConfig cannot load in the scratch copy only) and 301, 302, 303, 401 and the 205 residual all pass.
