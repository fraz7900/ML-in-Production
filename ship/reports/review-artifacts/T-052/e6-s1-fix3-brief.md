# T-052 S1, last narrow repair (D-594 a): the guard gets a database in which nothing is ever saved

**Read first** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `PROJECT.md`, `docs/project-map.md`, `docs/lessons.md`
Parts C and D; in `ship/reports/review-artifacts/T-052/`: `e6-s1-r3-opus/t052-s1r3-opus.json` (the five findings, with their reproductions
in `faults.py` beside it), `e6-s1-fix2/pr.md` (what stands today).

**Where:** branch `agent/T-052-s1-map`, head `3d222b2a0163f5b3285c9e398f83dc91840ee349`. Files: `safety/erase/map.test.ts`, and as little as
possible in `src/test-db.ts`. No other file; `map.ts` and the migrations stay as they are. At most about 90 changed lines.

## What is wrong (F-T-052-1070, MAJOR)
The guard runs all migrations in one transaction and compares what it sees with a second connection. Other test files COMMIT the same
migrations in the same database. `CREATE TABLE IF NOT EXISTS public.x` then makes nothing in the guard, the second connection sees the saved
table too, and all is green. The same with `CREATE SCHEMA IF NOT EXISTS` and `CREATE OR REPLACE VIEW`.

## What to build
1. **A database for the guard alone.** `testDatabaseUrl` takes an optional name (default: as today). The guard's name is the test database's
   name with `_test` replaced by `_guard_test`; a name that gets longer than 63 characters is refused with a clear message, never cut. It is
   made once if it is missing, and never dropped by the test. Nothing is ever committed in it: always `BEGIN` … `ROLLBACK`.
2. **Not empty at the start: fail loudly.** Before the first migration, the guard refuses if the database holds any schema except `public`
   and the system's own, or any relation outside the system's schemas. The message names the object and the database and says that this
   database belongs to the guard alone and may be dropped and is then made again.
3. **After the migrations** every schema except its own, `public` and the system's, and every relation outside its own schema (all kinds of
   today) is refused by name. The second connection and the two bracketing reads go away. The check of the final `search_path` stays.
4. **1073:** the schemas `pg_temp_*` and `pg_toast_temp_*` are no findings by themselves; a temporary table that is still there at the end is
   refused by its own name.
5. **1071:** after each file the guard asks whether it is still in the same transaction. If not: an error that names the file and says that a
   migration must not commit; the guard then drops its OWN schema (its own random name, nothing else).
6. **1072:** an error out of a migration gets the file's name in front, and that the guard runs all files in one transaction.
7. **1074:** one case each for a view and a partitioned table in `public`; the blank-reason test also for a table and for a foreign key.

## Red first (a commit of its own, pushed)
- The three forms of 1070: the test first SAVES the object in the ordinary test database, as another file would, with its own random name;
  then the guard with the same `IF NOT EXISTS` / `OR REPLACE` text must refuse it by name. The test drops its own object afterwards.
- "Not empty": the guard pointed at the ordinary test database while that object is there must refuse.
- `COMMIT` in a migration (a text that saves nothing outside the guard's own schema); a temporary table that is dropped again passes, one
  that stays is refused by name; the error with the file's name.
- Say for each case whether it is red on `3d222b2a` and for which reason. A case that cannot be red there (a new view case, for example) is
  said to be so and gets a planted fault.

**Approved changes to existing tests:** the texts may become pairs of file name and SQL; the pool may point at the guard's database; the
check "nothing is left behind" may look in the guard's database. No assertion gets weaker and no case goes away.

## Proof before "done"
- Planted faults, one at a time, with `--no-fsModuleCache`, each red with an AssertionError or the guard's own message and a test count:
  the guard on the ordinary database again; the check at the start out; the schema check out; the relation check out; only kind `r`;
  the transaction check out; `COMMIT` instead of `ROLLBACK`; each reason rule out. A table: fault, expected, seen.
- The order of CI: `consent-receipts.test.ts`, then the map test, with an unmapped `IF NOT EXISTS` table in a planted migration: red. Twice
  in a row on the same database: red both times.
- Five runs beside `f6b-hold.test.ts` on one database: green. Two map tests at the same time on one database: green (nothing committed).
- After an ordinary run the guard's database holds nothing: show the query.
- `src/safety/**`, `src/lock-sites*.test.ts`, every test of `test-db`, typecheck, lint.

## Rules of work
Short plain commands; no heredoc, no `sed`/`perl` edits, no variable in a redirect, no command text built from variables, no `rm`/`mv`, no
`git checkout` of files, never `npx`, no `paseo`. dcg or a permission rule blocks something: stop that step, report code and command, no
other way (exception: `PROJECT.md`, D-162 and D-583). No fetch, install, container, PR, push to `main`, force-push or `push -u`; push with
`git push origin agent/T-052-s1-map`. Vitest from `projects/yaarian/services/backend`: `../../node_modules/.bin/vitest run --no-fsModuleCache`,
at most 2 workers. Split long runs into independent parts. `DROP DATABASE` can take minutes here: wait, no second one. Scratch only in
`data/t052-s1f3/`, made in a command of its own first; it stays until I have copied it. Test database `yaarian_t052s1f3_test`; at the end
drop it and its `yaarian_t052s1f3_guard_test`, each by its full name. Untracked files that you find are not yours. No `shipctl`.
Commit trailer: `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`.

**First** the read-back in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and at most
ten lines of plan. Then stop and wait for my go.
**At the end:** the full head, the table of faults, the runs with counts, the size of the change, a renewed PR text in
`data/t052-s1f3/pr.md` (from `e6-s1-fix2/pr.md`; it describes the whole slice S1, not only this repair), and what you did not verify.
