# T-047 S3: the next server tests that must not depend on a fast computer

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know) and your plan in at most eight lines; then STOP until the orchestrator replies.

- **Base:** new branch `agent/T-047-s3-steady-tests` from `097613cff02d5ef90b82608543bde898380b8b0f` (T-047 S2, both reviews passed), in the folder named in your prompt; packages installed, shared code built. No fetch. A blocked git command: report the code and WAIT.
- Read in the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only): `ship/reports/review-artifacts/ci/t047-s2-brief.md` and `pr-t047-s2-body.md` (the pattern: wait for a state, not for a time; every changed test still catches its old fault); F-T-047-141 and 142 in `data/reviews/t047-s2-astra-r1.json`.

## What it is for
Each server change is checked by the whole suite on GitHub. One test that fails only because the computer is busy stops a good change and costs a new run. **These tests must fail for a real fault and for nothing else.**

## Do (test code only, under `projects/yaarian/services/backend/src`)
1. **141**, `join-removal.test.ts`, "timeout with an uncertain listing": the locks are let go by a timer that starts before the request; when the request starts late the answer is 204 instead of 503. Hold the second lock until the deadline has been seen to pass, or start the timer when the wait has been seen.
2. **142**, `join-check.test.ts` (about line 253): the comment and the name claim only what is measured (the lower bound and the number of looks), or the test shows the real reason of the end.
3. **`consent-migration.test.ts`, `pr139-r2-repro`, `pr139-r3-repro`:** these failed on a busy computer in full runs of the last days. Find each fixed time or short limit in them that such a run can break; repair those whose cause you can show, name the others.
4. Look through the other files of the suite for the same pattern (a `setTimeout` or a short limit that decides between green and red). **Only a list** in the text: file, line, what can go wrong, how likely. No change.

## Proof for each changed test
- The old fault that it guards, put back in a scratch copy, still turns it red, for the right reason.
- Green 10 times in a row under your own load (at most 4 busy processes, about a minute at a time, never while the orchestrator says that a full run is going on).
- No longer waiting than needed: the time of the file before and after goes into the text.

## Limits
- About 120 changed lines; past 180 tell me first. No product code, no change of the shared test settings, no test deleted, skipped or made weaker, no `retry`.
- At most 2 workers. No full suite. Checks: the changed files, typecheck, lint, `bash scripts/check.sh`.
- WIP commits stay local; push once, when all is green; no pull request (GitHub checks are stopped for a billing reason). Text into `data/pr-t047-s3-body.md`, without results of reviews.
- Commands (D-331): new files with your write tool, full paths, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`; scratch only in `data/<name>` at the root of the folder, cleaned at the end with `agent-scratch-clean`. A blocked plain command ends that step and is reported. Nobody uses `dcg allow-once`. No install, no `shipctl`, no memory files. Nobody pushes to `main`, force-pushes or deletes it.

Finish with a short message: head, lines, what each test proves, results, the list of point 4 in one paragraph, open points.
