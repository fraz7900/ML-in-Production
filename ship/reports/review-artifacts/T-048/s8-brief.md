# One server test that fails on a busy computer (test only)

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

Branch `agent/T-047-s2-join-check-time` (from `origin/main`, `8b8ba26e`), checked out in your folder, packages installed. Belongs to T-047 (shorter and steadier GitHub checks). Test code only.

## What it is for
`projects/yaarian/services/backend/src/join-check.test.ts`, "postcommit cleanup cannot hold up a committed denial indefinitely", failed once today in a full run on a busy computer: the inbox row read `work: 'check'` instead of `'remove'` (log: `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/backend-suite-t048-s7.log`, read only). The test gives the decision 800 ms and puts pauses of 350 and 200 ms into it, so 250 ms are left for everything else. GitHub's computers are slower than this one. **A red run there costs 20 minutes and hides real faults.**

## Build
1. **Show the cause first:** make it fail on purpose, for example with a slower answer of the fake LiveKit or a longer pause, without changing the product code, and compare the failure with the one in the log. If the cause is another one, stop and tell me: then it may be a fault of the server.
2. Make the test wait for **states** instead of times (the file already has `waitForPausedDenial`; the harness in `pair-lock-harness.ts` has barriers), or give the decision a budget that no ordinary slowness can use up, if the budget is not what the test is about.
3. **It must still catch what it was written for** (F-T-019, and F-T-029-1121, where its filter had become empty): the clean-up after the commit must not hold up a denial that is already stored. The breakage script is in the main checkout: `ship/reports/review-artifacts/T-029/F-T-029-1121.sh` and `F-T-029-1161.join-check-positive-control.patch` (read them; adapt them in your `data/`). Show that the breakage still turns the test red.
4. Look at the other tests in the same file and in `join-removal.test.ts` for the same pattern (a budget with pauses inside it). Repair only those in which less than about a second is left; list the rest.
5. Proof: the two files 20 times in a row while you load the computer moderately with your own second run of another test file (at most 3 workers altogether), all green; and the time they take before and after.

## Rules
- No change outside test files. No assertion gets weaker or goes away: for each changed line say what it proved before and what it proves now.
- Commands as in D-331: new files with your Write tool, changes with Edit, full paths written out, short plain commands; no heredoc, no `sed -i`, no variable in a redirect, no program name in a variable, no `rm` or `mv`. A blocked plain command ends that step and is reported as not verified; a blocked git command: report the code and WAIT. Nobody uses `dcg allow-once`.
- No `git fetch`, no install, no `sudo`, no write outside your folder and `/tmp`, no private data to outside services. No `.ai-handoff.md`, mem0, memory files or ledger. The test Postgres is shared.
- Typecheck, lint, `bash scripts/check.sh`. Push once, when all is green. No pull request (GitHub checks are stopped). Nobody pushes to `main`, force-pushes or deletes a branch. Text into `data/pr-t047-s2-body.md`.

Finish with a short message: the cause, head, changed lines, the 20 runs, what still catches the old fault.
