# T-052 S1, fix pass 1: the test that guards the map

The map itself is right: both reviewers went through all 29 tables, 211 columns, 34 foreign keys and 8 index expressions and found every word true. Astra: FAIL (4 MAJOR), Opus: PASS (9 MINOR). What is missing is in the **test**: things that a later migration could bring in and that nobody would notice. Two more older scans are red in the full run.

Start: `agent/T-052-s1-map` at `078b74bf28f63b364670fa6b16882e7dbe0a8eab`. Results: `data/reviews/t052-s1-astra.json`, `t052-s1-opus.json`; scripts: `e6-s1-review-astra/faults.mjs`, `e6-s1-review-opus/faults.py` beside this file.

## To repair
1. **F-T-052-960 (MAJOR, new, found by my full run):** `src/accept-marker.test.ts` ("keeps the digest and the marker out of every module except calls") and `src/email-confirmed-at.test.ts` ("finds no writer in the sources") are red because `map.ts` names those columns. The same exact-path exception as in the other two scans, one line each. All the other files of the full run were green.
2. **930, 931, 932, 903, 902: kinds that are not in use are forbidden, not mapped.** A test says that our schema has only ordinary and partitioned tables, plain views, sequences and indexes: no materialized view, no foreign table, no extended statistics (`pg_statistic_ext`). The message says: extend the map first. Another schema cannot be seen in the test database (every suite has a schema of its own there), so that one is held over the text of the migrations: no `CREATE SCHEMA`, no `SET search_path`, no table made or altered under a schema name.
3. **935, 901, 902, 936: the word about statistics.**
   - Turn the question round: EVERY column needs a word, except those of a short closed list of harmless types (boolean, integers, date, timestamps). So domains, `inet`, `uuid`, composite, ranges and whatever comes later are asked by themselves.
   - The test itself holds the exact list of what must be "off" (the 12 columns and `lower(handle)`). To set one of them to "sampled", somebody must then change the test too.
   - "sampled" carries one word of a closed list that says why (for example: fixed vocabulary; random id; staff code; number or time), beside the reason in words. That a person can still choose a wrong word is accepted.
4. **933:** the map holds the text of each index expression as the database prints it; a changed expression is red.
5. **937, 903:** the action on delete belongs to the link of a foreign key.
6. **934, 900:** `map.ts` exports the map and its types and nothing else, no re-export; and no string in it may name two or more of `removed_at`, `closed_at`, `asked_at`, `barred_at` (any case). So the end condition cannot hide there.
7. **904, 907:** `countBeforeFinish` always equals "goes" and `countExemption` is not used: take both out; S6 reads "goes". Inside a table that "goes", a column may only go or be emptied earlier. Export the types. The rule by which the columns of a step are found stands as a comment of at most three lines beside the types; no helper function now, S2 writes it when it uses it.
8. **908, 939, 938:** true reasons: staff ids are short codes that can be counted through; what the inbox stores comes from outside and is not checked by us before it is stored.

## Not now (decided by me, noted for the later slices)
- **940, 906:** a linked invitation must not hold up the end: S6 (or the slice before it) caps its end at the day the erasing is due.
- **941 and the pending inbox rows:** "all counted tables are at zero" is not the whole end. S6 also asks for the expired hash in the receipt and for inbox rows of the calls. One sentence of this beside the types.
- **905:** samples of erased pairs in `pg_statistic` hold random ids only; S6 decides.
- **`terms_version`:** S2 drops NOT NULL and adds a check: empty only together with `profile_erased_at`.

## How
- First the reproductions as red tests in a commit of their own: a table of planted cases that each run in a transaction or schema of the test and must turn the guard red (materialized view, extended statistics, `inet` and a domain over `jsonb` without a word, `bio` as "sampled", a changed expression, a changed action on delete, the condition as a string, a wrong column in a table that "goes"). So the guard's checks must be functions that the test can call with a changed map or a changed schema. If that takes more than about 150 lines, keep the four MAJOR ones as lasting tests and prove the rest once by planted faults in your report.
- Then the repair. Existing checks are not made weaker. Size: at most about 200 added lines in all; past that stop and tell me.
- Checks: `src/safety/**`, `src/lock-sites*.test.ts`, `src/accept-marker.test.ts`, `src/email-confirmed-at.test.ts`, `src/auth/**`, `src/calls-warmup-consumer.test.ts`, `src/pr1*scan*.test.ts`, typecheck, lint; **run Vitest from `services/backend`** (some tests start the server by a relative path). I do the full run.
- Rules of work as before. Clean your old scratch first with `agent-scratch-clean data/t052-s1` (my copy is made); new scratch `data/t052-s1f/`, database `yaarian_t052s1f_test`.

Report: commits, a table finding → place → red before / green after, the faults, commands and results, what you did not do. Update the text for the PR in your scratch.
