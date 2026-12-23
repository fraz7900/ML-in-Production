# #206 (T-041 S3b, calls know their kind): first full review at 3849048e

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Head `3849048e9aa32cbb1c868f45d522752ff34be237`, checked out, packages installed, shared code built. It contains the final #205 (`0e6d2018`, both reviews passed) and `origin/main` at 28fb2867.
- **Your object, exactly:** `git diff 7ddd1a9fdb459405d676f5fc417a91cb4eece0e0 3849048e` (that tree is #205 plus main without this slice): 8 files, 589 added lines, about 200 of them not tests. Critical area (`calls/**`). The size is accepted (D-304).
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`): `docs/project-map.md`; `docs/review-protocol.md`; `tasks/T-041.md`; D-292, D-299, D-300, D-302, D-318 in `ship/decisions.md`; the briefs `ship/reports/review-artifacts/T-041/s3b-brief.md` and `pr206-restack-brief.md`; the text `ship/reports/review-artifacts/T-041/pr206-body.md`. Known: the s3b brief wrongly lists "replacement" as an end of a practice call.

## What it is for
A practice call (two strangers never; two people who agreed on a practice through a request) uses the same `calls` table as a call between friends. This slice makes `calls/` know the kind. Practice calls stay switched off; **calls between friends must behave exactly as before.**

## Judge
1. **Friend calls:** is there any changed answer, event, push, lock, query or time for a friend call? Compare with 0e6d2018.
2. **Practice calls:** can one be read, ended and timed out correctly, by both people, also when `planned_end_at` or the request row is missing? Can a person who is not in it learn that it exists? Does any path put a person's id, language or request into a log?
3. **Unknown kinds and missing times** end safely (nothing stays live for ever, nothing throws in the sweep and stops the others)?
4. **The three UPDATEs** that now name the old state: what happens when a row was changed in between (0 rows)? Is the new error in `finishCall` / `expireCall` right in every caller, or can it turn a harmless race into a 500 or an unfinished clean-up?
5. `ended_at` / `end_kind`: true for each way a practice call ends? Friend rows stay NULL?
6. **Locks:** the order as in `lock-sites.ts`; the extra read of `talk_requests` outside a lock.
7. **The scanner** (601, 602, 621, 622): closed, and does the rule still find every real violation? The change to `sqlStatements` is used by other rules too: do they see the same as before?
8. Do the tests fail when their line is taken out? Was an existing test weakened? Is the text of the pull request true?

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; mutations only on copies in this folder's git-ignored `data/`. Single test files, at most 2 workers, about a minute per run, your own schema on the local compose Postgres. A full backend suite may be running beside you: repeat a time-out by itself.
- **So that the guard dcg can judge your commands (D-331):** new scratch files with your write tool, full paths, short plain commands; no heredoc, no variable in a redirect, no program name in a variable. If a plain command is blocked, that step ends and goes under "not verified"; report the code. Nobody uses `dcg allow-once`.
- No commit, push, fetch, install, `sudo`, deletion outside your own scratch, or write outside this folder. Leave the data of earlier reviewers alone; do not look at the other reviewer's results.
- GitHub checks are stopped for a billing reason; not a finding. No private data to any outside service.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
