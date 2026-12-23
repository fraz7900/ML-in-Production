# T-047 S1 (four backend test files at once on GitHub): last short check at 6923a63b

**Read-back first (D-283), short:** goal; the larger feature; what must not be touched; what depends on this; what you do not know. Then STOP until the orchestrator replies.

- Head `6923a63b`, checked out, packages installed, shared code built. Base `8b8ba26e` (main): 4 commits, 3 files, about 20 changed lines. **The new part is `a46b520c..6923a63b`**, one test file.
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only): D-317, D-337 in `ship/decisions.md`; the brief of this pass `ship/reports/review-artifacts/ci/ci-time-s1-fix2-brief.md`; the reviews at a46b520c `data/reviews/t047-s1-astra-r1.json` (FAIL: 41 MAJOR, 42) and `data/reviews/t047-s1-opus-r2.json` (PASS: 21 to 24); their tests in `ship/reports/review-artifacts/ci/t047-s1-astra-r1/` and `t047-s1-opus-r2/`; the text `ship/reports/review-artifacts/ci/pr-ci-s1-body.md`; `docs/review-protocol.md` (`git show origin/main:<path>`).

## Judge
1. **41 / 21:** can a late push of an earlier call, in any legal order, still make the comparison fail? Is an unexpected or doubled push (another kind, another account, this call) still seen? Can the list of earlier calls take out too much?
2. **22:** is 1,600 ms right, and does nothing in the test wait longer than the ring lives?
3. Can a late entry in `standard` or `logs` spoil the test in the same way? If so: new, or already so at the base?
4. Is the text true (42, 24)?
5. The rest of the slice was examined in three reviews; look at it as a whole once and say if anything makes it unfit to merge.

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; scratch only in this folder's git-ignored `data/`. Single test files, at most 2 workers, about a minute per run; not the full suite. Other agents use the local test database: repeat a time-out by itself.
- **So that the guard dcg can judge your commands (D-331):** new scratch files with your write tool, full paths, short plain commands; no heredoc, no variable in a redirect, no program name in a variable. If a plain command is blocked, that step ends and goes under "not verified"; report the code. Nobody uses `dcg allow-once`.
- No commit, push, fetch, install, `sudo`, deletion outside your own scratch, or write outside this folder. Leave the data of earlier reviewers alone; do not look at the other reviewer's results. No private data to any outside service. GitHub checks are stopped for a billing reason; not a finding.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
