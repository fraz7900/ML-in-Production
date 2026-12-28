# Review of T-052 E6 part 2, slice S1, round 2 (delta)

You are a fresh reviewer; you did not write this and did not review round 1. CRITICAL slice (`safety/**`): one Opus and one Astra at the same head.

- **Head** `e85fae779c538dcc113a0a72e092ad4c4da52215`, round-1 head `078b74bf28f63b364670fa6b16882e7dbe0a8eab`, base `27f2f4440073a7f1bb05e019b8bc930d3cbaa705`.
- **To review:** `git diff 078b74bf28f63b364670fa6b16882e7dbe0a8eab e85fae779c538dcc113a0a72e092ad4c4da52215` (two commits: `3d403caa` nine failing tests, `e85fae77` the repair).
- **What it is:** `safety/erase/map.ts` lists every table, column, foreign key and index expression with what becomes of it when an account is erased; `map.test.ts` compares it with a freshly migrated database. It erases nothing. S2 to S6 will rely on it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` Part D, `docs/review-protocol.md`; in `ship/reports/review-artifacts/T-052/`: `e6-design.md` sections 5, 6, 8; `e6-s1-review-brief.md` (what S1 is, and the **rules of work**, which hold unchanged); `e6-s1-fix1-brief.md` (what the repair had to do); `e6-s1-fix1/pr.md` (the builder's table); the two reviews of round 1: `data/reviews/t052-s1-opus.json` and `data/reviews/t052-s1-astra.json`.

**Settled, not to be opened again:** up to 260 added lines for the repair (S1 is nearly all data); kinds of storage not in use are forbidden instead of mapped (930 to 932); consent counters that an earlier step resets count as emptied; 905, 906, 940, 941 belong to S6 and `terms_version` to S2 (ledger, 2026-12-27, 19:28).

**Your work**
1. Each finding of round 1: fixed, not fixed, or moved with a reason. The MAJOR ones, 930, 931, 932, 935 and 960, by your own attempt and not by the builder's test alone.
2. Did the repair make a word of the map wrong? Read the changed entries of `map.ts` against the migrations: sampling categories, delete actions of the foreign keys, index expressions, the split of the `consent_writers` columns.
3. **Can the new guards be passed by somebody in good faith?** The scan of the migrations for other schemas (`create schema`, `search_path`, qualified names, comments, quotes); the list of private columns; the check of the map as plain data. And the other way: would an ordinary, harmless migration of the next months be refused, with a message that does not help? S2 adds columns, checks and indexes to `accounts` and `reports`.
4. The two exceptions in `accept-marker.test.ts` and `email-confirmed-at.test.ts`: only this one path, and is the rule behind each scan still held?
5. Were older tests weakened? The nine tests of the first commit must be unchanged in the second, except where a type changed.

**Faults:** at least three of your own, one at a time, loaded for certain (`--no-fsModuleCache`; a red shows an AssertionError or the guard's message, and a count of tests).
**Checks:** `src/safety/**`, `src/lock-sites*.test.ts`, `src/accept-marker.test.ts`, `src/email-confirmed-at.test.ts`, typecheck, lint; Vitest from `projects/yaarian/services/backend`, at most 2 workers, `YAARIAN_DB_TESTS` never `0`. The whole server suite is run by me.
**Findings:** ids, scratch folder and database as my message says; severity by the rubric (MAJOR needs a saved reproduction AND a broken acceptance point or documented behaviour). JSON as in the round-1 files, `decision` null, in your scratch.

**First** a read-back in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know), then stop and wait for my go.
**Finish with:** PASS or FAIL, one line for each finding of round 1, new findings, your faults, the commands with results, what you did not check.
