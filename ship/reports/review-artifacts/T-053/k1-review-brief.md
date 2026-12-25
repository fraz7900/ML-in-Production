# Review: T-053 K1 (results of reports, and a staff log that nobody changes), fresh Opus, round 1, as CRITICAL

Yaarian is a friends-first calling app. Reports are stored today, and nothing more. This slice gives them a result and adds a log of what staff do. A command for staff comes later and will use only these functions. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian", reports and retention), `docs/threat-model.md`; `ship/reports/review-artifacts/T-053/k1-brief.md` (what was asked); D-498 in `ship/decisions.md` (lines of a report never carry the account); the builder's text `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/pr-t053-k1-body.md` (claims to be checked); migrations 001, 003, 022, 025, 035.
**Decided while it was built:** closing an unopened report is refused (`not_opened`); opening again writes a line and keeps the first time; only `suspend` lines carry an end; the T-036 test expects five more empty columns.

**Diff:** `fa3b50b80dce98d15165a8c04d7cf475cd958852..987ee4a7`. **Your folder** is in my message: `git switch --detach 987ee4a7`, `npm run build:shared` in `projects/yaarian`. New findings: F-T-053-206 to 225.

**Look hardest at**
1. **The log:** every way to change, remove or fake a line from an ordinary connection of the server (UPDATE, DELETE, TRUNCATE also with CASCADE, COPY, a rule, inheritance, MERGE, ON CONFLICT, the number and the time given by the caller). Can a decision happen without its line, or a line without its decision (error, rollback, savepoint, two at once)? What the text claims about the limits: true?
2. **What the log gives away:** does any line, together with what stays in the database after a report is deleted, still say who was reported or who reported (D-498)? Can free text get in through any column?
3. **Retention:** 30 days, preserved ones, the job that deletes: unchanged for opened, closed, reopened and preserved reports; the note goes with the report. Nothing is held longer or gone sooner.
4. **The functions:** two at the same moment, a report that is deleted in between, reopen and close again, a closed and preserved one; every answer true.
5. **Migration 037:** on a filled table with the old server running beside it (locks, duration, `NOT VALID` as claimed), the gap of number 036, going back to the older server.
6. **The lock scan's new rule** and the order beside a new report, a block, the retention job.
7. Do the tests hold it? Faults of your own, `--fsModuleCache=false` or an own cache folder each; prove that each has loaded.

**Checks:** the new tests, safety, retention, migrations, the lock scans, typecheck, lint. No full run (clean: 2747). `--maxWorkers=3 --testTimeout=15000 --hookTimeout=30000`.
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no `xargs`, no variable in a redirect, no `rm`/`mv`. One test run at a time. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t053-k1-opus-r1/` at the ROOT of your folder; leave it until I write that my copy is made (caches in `cache/`, copies of source in `copies/`). Databases and schemas that you make carry your own prefix and are dropped by you, by full name. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal details in result files.
A BLOCKER or MAJOR needs a saved reproduction. Rate as if staff used it today. Result file `data/t053-k1-opus-r1.json` in the form of `data/reviews/t053-s1c-opus-r1.json`. Do not stop for a read-back: start, and finish with the verdict, new findings in one line each, your answers, what you did not verify.
