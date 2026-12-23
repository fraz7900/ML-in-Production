# T-048 S7 (the server survives a lost database connection): first review

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- The head `dbceb1b3` is checked out in your folder (branch `agent/T-048-s7-lost-connection`); packages installed, shared code built. The author used the same folder and is finished; leave the branch and the author's files in `data/` as they are. **Your object is `8b8ba26e..dbceb1b3`**: 259 added lines, 242 of them one new test file. No pull request yet (GitHub checks are stopped for a billing reason; not a finding).
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only), folder `ship/reports/review-artifacts/T-048/`: the brief `s7-brief.md`; the text `pr-t048-s7-body.md`; the finding that led to it: F-T-048-167 in `data/reviews/t048-s3b-opus-r1.json`, script `s3b-opus-r1/lost-connection.mjs`. D-372 in `ship/decisions.md`; `docs/review-protocol.md`.

## Judge
1. **Does the server really survive** in every way a connection can end while it is in use: between two statements of a transaction, during a statement, during COMMIT, while it is being opened, in the pool for deliveries and the one for maintenance, in the long-lived listener for revoked sign-ins, many at once (a whole restart of PostgreSQL: end all connections of your own schema at the same moment)? Does everything recover by itself afterwards, also the timers and the listener?
2. **Is anything now swallowed that must end the process or reach somebody?** A programming error, a failure at the start, a database that stays away. Is a lost COMMIT still reported to the caller as "not known"?
3. **Memory and order:** listeners pile up on a connection that is used again; the `WeakSet`; two log lines or none for one loss.
4. **The log:** one fixed line without details in every one of these cases.
5. The first full run of the author had one red test in `join-check.test.ts` (an 800 ms budget on a busy computer; five single runs and a second full run were green, and that test is being repaired separately). Is there any way in which this change could have caused it?
6. Do the two tests fail when the repair is taken out, and do they end only connections of their own? Are the README and the text true?

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; changed copies only in this folder's git-ignored `data/`. Single test files, at most 2 workers, about a minute per run, independent parts side by side. The test Postgres is shared with others: **end only connections of your own schema, chosen by a unique `application_name`; never restart or stop PostgreSQL, Redis or a container.**
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. If a plain command is blocked, that step ends and goes under "not verified"; report the code. Nobody uses `dcg allow-once`.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave your own scratch until the orchestrator has copied it. No private data to any outside service. No `.ai-handoff.md`, mem0 or memory files.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
