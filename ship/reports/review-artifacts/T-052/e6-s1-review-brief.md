# Review of T-052 E6 part 2, slice S1: the map of what is stored (round 1, full)

You are a fresh reviewer; you did not write this. CRITICAL slice (`safety/**`): one Opus and one Astra review at the same head. Head, base and your folder are in my message.

**What it is.** The server erases ended chats already; part 2 will erase the rest of a deleted account by day 30. S1 erases nothing. It adds `services/backend/src/safety/erase/map.ts`: every table, column, foreign key and index expression of the database with one word, a reason, the step that empties it and whether it is counted before the end; and `map.test.ts`, which compares the map with a freshly migrated database in both directions. S2 to S6 will read the map: **what is wrong or missing here is forgotten data later.** `ERASING=all` stays refused.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md` Part D, `docs/review-protocol.md`; `ship/reports/review-artifacts/T-052/e6-design.md` sections 5, 6, 8; `e6-s1-t1-brief.md` beside it (S1, "Both"); `ship/decisions.md`: D-532, D-539, D-544, D-546. The builder's text and fault table: given in my message.

**Agreed with the builder** (judge it, but it is no breach of the brief): the limit was raised to 470 lines, because the slice is nearly all data; the exception for `map.ts` in two older source scans (`ended.test.ts`, `f6b-hold.test.ts`), with a new test that holds `map.ts` to plain data.

**Look hardest at**
1. **Is every word true?** Go through all 29 tables yourself, with the migrations and with the code that writes and deletes each column: does the step named really own it, does a table that "stays" hold anything that names or describes a person, is a "reason" wrong (for example "fixed vocabulary" for a column that takes free text; "opaque id" for something that can be guessed or tied to a person; a hash)? Compare with section 6 of the design, line by line; every difference is either a finding or explained.
2. **Statistics:** each column with "sampled": what lands in `pg_statistic`, and does it harm? Can a column with personal data be given the word "sampled" with an empty phrase as reason and pass? Index expressions, columns of kinds that the check does not see (domains, enums, ranges, `inet`, `uuid`, composite, dates), extended statistics (`CREATE STATISTICS`).
3. **What escapes the test?** Views, materialized views, partitions, sequences, tables in other schemas, generated columns, dropped columns, a foreign key that changes its ON DELETE rule (is that part of the link?), triggers. Which of these can really come in this project; is the message good enough for somebody in a year?
4. **The step and count rules:** does "counted before the end" cover every table from which rows of a person must be gone? Which row could be left although every counted table is at zero?
5. **The form for S2 to S6:** can they ask "which tables does this step empty" without reading prose? Is something there that nobody will need?
6. **The two exceptions** in the older scans: could the forbidden condition now hide in `map.ts`? Try it.
7. **The facts for S2** in the PR text (NOT NULL columns, order of the foreign keys): right and complete? Try the order on a filled database.

**Faults:** plant at least four of your own beside those of the builder, one at a time, each with a proof that it was loaded (`--no-fsModuleCache`; a red must show an AssertionError and a count of tests).

**Checks:** `map.test.ts`, `src/safety/**`, `src/lock-sites*.test.ts`, `src/erase-migration.test.ts`, typecheck, lint. No full backend run: I do that. At most 2 workers. Do not run the same file twice at once on one database.

**Findings:** ids as my message says, class and cause tag, severity by the rubric (MAJOR needs a broken acceptance point or documented behaviour AND a saved reproduction). Result as JSON (form as `data/reviews/t048-smallb2-opus.json` in the main checkout, `decision` null) in your scratch.

**Rules of work:** short plain commands; no heredoc, no `sed`/`perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; own database on 127.0.0.1, dropped at the end by its full name; planted faults only in your own folder and taken back, `git status` clean at the end; scratch only in `data/<name>/` of my message, left until I write that my copy is made. dcg or a permission rule blocks something: stop that step, report code and command, no other way. Codex: asking for escalated permission is the normal way out of your own sandbox; ask with whole scripts. No fetch, install, container, push, agents. Untracked files that you find are not yours. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. No `shipctl`.

**First** a read-back in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know), then stop and wait for my go.

**Finish with:** PASS or FAIL, the findings in one line each, your answers to 1 to 7, the faults, the commands with their results, what you did not verify.
