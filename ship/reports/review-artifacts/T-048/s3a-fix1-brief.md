# T-048 S3a, fix pass 1: the scan for two special keys, and one server error (F-T-048-141, 142)

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

The author of S3a has hit the limit of their account, so you take this pass over. Branch `agent/T-048-s3a-replace`, checked out in your folder at `ed995c0c`, packages installed; new commits only. Paths are under `projects/yaarian/services/backend/src`. CRITICAL area (`auth/**`).

**Read** in the main checkout `/home/fraz79/projects/paseo-trial-repo`: `data/reviews/t048-s3a-astra-r1.json` (141, 142) with its tests in `ship/reports/review-artifacts/T-048/s3a-astra-r1/`; the design `ship/reports/review-artifacts/T-048/design.md`, 3.4 and 3.5; D-366, D-374, D-377 in `ship/decisions.md`.

## What it is for
A phone that has lost its sign-in may close its old account and make a new one. Two kinds of database keys (advisory locks) keep that safe: `(0, 0)`, one replacement at a time, only in `auth/replace.ts`; and an account's key `(0, lock_seq)` in the exclusive mode, only in `db.ts`, `lockAccountForStatus`. `lock-sites.ts` is a scan that refuses any other place, so that later code cannot break this. **The code is right today; the scan misses other ways of writing the same thing.**

## Build (tests first; take the two reproductions over as failing tests)
1. **141 (MAJOR).** The scan in its final form:
   - any letter case; spaces before and after a cast; the pair `(0, 0)` also in the shared mode; the `try` forms;
   - every other exclusive key with two integers is refused outside the helpers that own one (`lockPairKeys`, the call key, the notice key);
   - shared account keys stay allowed, and the production code passes unchanged.
   
   A later branch of the same author already has most of it: `git show ad974aec:projects/yaarian/services/backend/src/lock-sites.ts` and `git show 8e3d3d6c:…` (findings 124, 166 and 203). Take that form over, with its tests, and add what 141 needs, so that the later branches only have to accept this version. Not yours: anything else from those branches.
   
   One table test with all spellings of Astra and of the earlier reviewers (`s3a-opus-r1/`, `s3b-opus-r1/`, `s4-opus-r1/` beside the first folder), refused and allowed ones. Name in the comment the unlikely spellings that stay unseen.
2. **142 (MINOR).** Somebody reads their own profile at the very moment in which their phone replaces the account with the same handle: today 500, because the row already has its internal name. It must be the same ordinary refusal as for an ended sign-in (look at what the next request of that sign-in gets). Read only active rows. The internal name never leaves the server. Look for other places in this slice's reach that read one's own row after the sign-in was checked, and tell me what you find; repair only what gives a 500.

## Rules
- No existing test gets weaker; if one turns red, stop and tell me. Break each new rule once on purpose and see its test turn red; undo it.
- Checks: `replace`, `account-lines`, `lock-sites*`, the profile tests and the two changed tests in `backend.test.ts`; independent files side by side, at most 2 workers; typecheck, lint, `bash scripts/check.sh`; the full backend suite once, **after asking me** (`--maxWorkers=4 --testTimeout=15000 --hookTimeout=15000`). The test Postgres is shared.
- Commands as in D-331: new files with your Write tool, changes with Edit, full paths written out, short plain commands; no heredoc, no `sed -i`, no variable in a redirect, no program name in a variable, no `rm` or `mv`. A blocked plain command ends that step and is reported as not verified; a blocked git command: report the code and WAIT. Nobody uses `dcg allow-once`.
- No `git fetch`, no install, no `sudo`, no write outside your folder and `/tmp`, no private data to outside services. No `.ai-handoff.md`, mem0, memory files or ledger.
- Push once, when all is green. No pull request. Nobody pushes to `main`, force-pushes or deletes a branch. Write what changed for the pull request into `data/pr-t048-s3a-fix1.md`, without results of reviews.

Finish with a short message: head, lines, which test was red with which breakage, results, open points.
