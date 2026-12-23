# #206 (T-041 S3b, calls know their kind): take in the final #205, close four scanner points

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Folder: the current one, branch `agent/T-041-s3b-call-kind`, head `14000067`. Packages are installed.
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`): the brief of this slice `ship/reports/review-artifacts/T-041/s3b-brief.md`; the text of the pull request (`gh pr view 206`); findings 601, 602 in `data/reviews/pr205-opus-r2.json` and 621, 622 in `data/reviews/pr205-astra-r1.json`; probes in `ship/reports/review-artifacts/T-041/pr205-opus-r2/` and `pr205-astra-r1/`.

## 1. Merge `0e6d2018` (the final #205, which contains the final #197)
A normal merge commit, no rebase, no force-push. One conflict: `services/backend/src/lock-sites.ts`. #205 made the check for missing known S3b UPDATEs depend on `sources.has(...)`; #206 removed that whole list, because the three UPDATEs now name the state. **#206's side wins: the list stays removed.** Everything else of #205 stays.
Then check by hand that nothing of #205 or #197 was lost: `git diff 0e6d2018 HEAD` may show only what S3b changes, plus `origin/main`.
The practice fixture (`test-practice-call.ts`) must use ids of the shapes that #197 now demands. Do not loosen a shape.

## 2. The scanner rule S0-12b (`lock-sites.ts`), red tests first
- **601 / 622:** a `WITH … WHERE …` before `UPDATE calls SET state` hides the UPDATE. Begin reading at the UPDATE (the Opus reviewer's line: `const update = norm.slice(Math.max(0, norm.search(UPDATE_CALLS_SET)))`, used for both the SET part and the WHERE check). Also two UPDATEs in one statement: both are looked at.
- **602:** a room write with `CASE WHEN state = 'accepted'` in SET is no change of the state: look for `state` as the target of an assignment, `/(?:\bSET|,)\s*state\s*=/i`.
- **621:** an SQL line comment (`-- …`) swallows the rest, because the line breaks are removed first. Remove comments before joining the lines.
- One test for each of the reviewers' cases, both ways: the violation is found, the harmless form passes. The real sources give 0 violations, and every test file that uses the scan still passes.

## 3. The comment in migration 027 (F-T-041-603)
**Do not touch it.** 027 belongs to #205. Only tell me if a line number in this slice's own comments is wrong.

## Checks
`npm run typecheck`, `npm run lint`, all test files that use the scan, and `calls-kind`, `one-live-call`, `talk-schema`, `join-*`, `sweep*`, `cleanup-*`, `accept-marker`, `rooms-s4*`, `stale-room`; `bash scripts/check.sh`. At most 2 workers; repeat a time-out by itself. Split the list into two commands instead of one long one.

## Finish
Push once, when all is green. #206 stays a draft. Put the new text of the pull request into `data/pr206-body.md` (head, what was merged, the four points, results); I set it. Then a short message: head, conflict, tests, open points.

## Rules
- So that the guard dcg can judge your commands (D-331): new scratch files with the Write tool, full paths, short plain commands; no heredoc, no variable in a redirect, no program name in a variable. If a command is blocked, report the code; a blocked git command means you WAIT. Nobody uses `dcg allow-once`.
- No `git fetch` (0e6d2018 is here already), no install, no `sudo`, no force-push, nobody pushes to `main`. Delete only your own scratch with `agent-scratch-clean`. Not in this slice: `packages/shared/**`, rooms/**, migrations.
