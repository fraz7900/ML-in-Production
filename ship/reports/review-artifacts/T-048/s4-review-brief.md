# T-048 S4 + S4b (a block that comes after the account was closed): first review

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Two branches on top of each other; the upper head is checked out in your folder, packages installed, shared code built. **Your objects: S4 = `fa1db22e..bba7ef9c`** (`agent/T-048-s4-late-block`, about 430 added lines, 370 of them one new test file) and **S4b = `bba7ef9c..ad974aec`** (`agent/T-048-s4b-s3b-findings`, 60 added lines: the MINORs 161 to 164 and 166 of the last review). Give **one verdict for each**. Below lies S3b (`fa1db22e`, Opus PASS). Migration 030; reviewed as CRITICAL. No pull request yet (GitHub checks are stopped for a billing reason; not a finding).
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`), folder `ship/reports/review-artifacts/T-048/`: the design `design.md` (revision 3), **section 4.2**, 3.5, 9 (S4; its test 7 is dropped, D-367), 10; the brief `s4-brief.md`; the texts `pr-t048-s4-body.md` and `pr-t048-s4b-body.md`; the last review `data/reviews/t048-s3b-opus-r1.json` with its probes in `s3b-opus-r1/`. D-345, D-349, D-357, D-367, D-372 in `ship/decisions.md`; `docs/threat-model.md`, `docs/review-protocol.md`.
- The people in the design: O is the closed account, S the living account of the same phone, X the person who blocks O too late.
- Settled with the author: a request from S that was on its way when X's block was stored arrives as an ordinary one; no test can reach the second check of an action, and it stays; before a rollback held requests are set to `expired` (an older server still shows them in the raw list, the app does not).

## Judge
1. **Can S still reach X, or see anything of X?** Every way in the code of this head: discovery with its cursor, profile, a request, an answer to a request, chat, calls, consent, reports, events, pushes, counts. Also after S is replaced again, and after X is replaced.
2. **Can X learn that O and S belong together?** Compare X's life with and without the late block: status, body, headers, events, their order, the number of statements; a second request, cancelling, 14 days later, a block or a report on S, S closing the account, S blocking X. What if X reads the list or writes at the moment of the block?
3. **Can S learn that X blocked them?** S's request gets 404 while a held one from X is pending: is there any trace of it (a different code, a conflict, a limit, a time)?
4. **"Connected" as the exception:** friends, or a pending request that both see. Is the rule right at the edges (run out but not swept, friendship removed, a held request beside a visible one)? Can S use it to get round the block?
5. **The held row for good:** every place that reads or changes `friend_requests`, also `accountUsed` and the limit, the sweep, the clean-up.
6. **Races** with two real connections: X blocks O while S asks X, while X asks S, while S is being closed. Locks: is there a new wait or a new order?
7. **Speed:** the rule stands in the discovery query for every candidate. Measure with some thousand accounts and a line with several closed accounts and many blocks (`EXPLAIN ANALYZE`, with and without).
8. **Migration 030:** old rows, twice, with a running server; the rollback text.
9. **S4b:** are 161 to 164 and 166 closed? Does the scan rule refuse something that is allowed today?
10. Do the tests fail when their line is taken out (samples)? No existing test weaker? Are the README and both texts true?

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; changed copies only in this folder's git-ignored `data/`. Single test files, at most 2 workers, about a minute per run, independent parts side by side; your own schema on the local compose Postgres, about 10 connections at most. Hold the database-wide key `(0, 0)` only briefly. Repeat a time-out once by itself.
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. If a plain command is blocked, that step ends and goes under "not verified"; report the code. Nobody uses `dcg allow-once`.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave the data of earlier agents alone, and your own scratch until the orchestrator has copied it. No private data to any outside service. No `.ai-handoff.md`, mem0 or memory files.
- Result as JSON, one file for each branch: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: both verdicts, findings, what you ran, what you did not verify.
