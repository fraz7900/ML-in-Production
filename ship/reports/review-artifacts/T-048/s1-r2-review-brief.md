# T-048 S1+S2 (a sign-in lasts a year; the number of the installed app only as a hash): second, short review

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- The head is checked out in your folder (branch `agent/T-048-s1-year-and-hash`, `git rev-parse HEAD`); packages installed, shared code built. **Your object is `8b8ba26e..HEAD`**: about 330 lines, 245 of them one new test file. CRITICAL area (`auth/**`) and migration 029. No pull request yet (GitHub checks are stopped for a billing reason; not a finding).
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`), folder `ship/reports/review-artifacts/T-048/`: the design `design.md`, sections 1, 2, 3.1, 3.3, 9; the brief `s1-brief.md`; the text `pr-t048-s1-body.md`; the earlier check of the design `data/reviews/t048-design-opus-r1.json` with its SQL in `design-opus-r1/`. D-267, D-269, D-341, D-349, D-350, D-353 in `ship/decisions.md`; `docs/threat-model.md`, `docs/review-protocol.md`; migrations 026 to 028 at `b006ea5a` (they come before 029 when all are merged).
- **First review** (fresh Opus, PASS at 7b5bd018): 31 to 35 MINOR: `data/reviews/t048-s1-opus-r1.json`, tests and results `s1-opus-r1/`; brief of the pass `s1-fix1-brief.md`. The new part is `7b5bd018..HEAD`. The column is no longer rewritten; ids go by UPDATE and ANALYZE, and a check refuses a plain id. **Judge first:** are 31 to 35 closed? Repeat the first reviewer's test of the old server under the upgrade (`F-T-048-31-upgrade-401.test.ts`) against this head. Then take samples of the points below; the first review found them right.

## Judge
1. **Nobody loses their account through this change:** registration, renewal, an expired sign-in, a sign-in made before the upgrade, a clock at the edge; the upgrade itself with a server running (the author's risk: a request in flight sees an empty table and gets a 401); a rollback; an app that does not know the year.
2. **Migration 029:** on tables with rows of every kind (banned, suspended, `install_id` NULL, capital letters), after 026 to 028 and without them, run twice, stopped halfway; the locks and their order against a running server; foreign keys and triggers on `accounts` that a rewrite touches; the partial indexes; the checks for `closed`.
3. **The trigger:** main's own INSERT with a known, a banned and a new phone; can a plain id get in by any other way (UPDATE, `seed.ts`, tests, COPY)?
4. **Where the plain id or its hash can still be seen:** columns, logs, replies, errors of the driver, Redis, statistics; is what remains said truly in the README?
5. **Behaviour otherwise unchanged:** a second registration from the same phone gets the same 409 in status, body, headers and time; rate limits as before.
6. **The year:** is anything else built on 30 days (server, contract, docs, clean-up, tests)? What gets worse, and is it said?
7. Do the tests fail when their line is taken out (samples)? Were existing tests changed only as allowed? Is the text true?

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; changed copies only in this folder's git-ignored `data/`. Single test files, at most 2 workers, about a minute per run, your own schema on the local compose Postgres. Repeat a time-out by itself.
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no `rm`. If a plain command is blocked, that step ends and goes under "not verified"; report the code.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave the data of earlier agents alone. No private data to any outside service.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
