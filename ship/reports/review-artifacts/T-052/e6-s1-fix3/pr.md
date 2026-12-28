## Summary

T-052 S1 adds the erasure map for the schema at migration 042 (`safety/erase/map.ts`) and the test that holds the map to the migrations. It changes no migration, no dependency and no runtime behaviour.

The map records, for 29 tables, 211 columns, 34 foreign keys and 8 index expressions, what erasing an account does to each, why, in which step, and whether sampled planner statistics are allowed. S6 derives its count set from the tables marked `goes`. The map carries index expression definitions, foreign-key delete actions and a closed category for each sampled value.

## What the test refuses

- A table, column, foreign key or index expression that the migrations make and the map does not name, or the reverse.
- A table, column or foreign key with a blank reason; a column in a disappearing table that is neither removed with its row nor cleared in an earlier step.
- A protected column that is missing or renamed, or that has statistics on.
- A materialized view or extended statistics in the schema.
- A map that is anything but literal data: imports, functions, calls, templates, SQL keywords or a hidden end condition.

`accept-marker.test.ts`, `email-confirmed-at.test.ts`, `ended.test.ts` and `f6b-hold.test.ts` exempt exactly `safety/erase/map.ts` from their source scans, because the map names columns and decides nothing.

## The migration guard

The guard runs all migrations in one transaction, under a fresh schema, and rolls it back. It has a database of its own, the test database's name with `_test` replaced by `_guard_test`. The test makes it if it is missing and never drops it. Nothing is meant to be saved there, so `CREATE … IF NOT EXISTS` and `CREATE OR REPLACE` always make their object, whatever other suites have saved in the ordinary test database.

It refuses:

- a database that already holds a schema besides `public` and the system's, or a relation (it names at most five, and the database, which may be dropped and is then made again);
- after the migrations, any schema besides its own, `public` and the system's, and any relation outside its own schema;
- a temporary table that is still there at the end, by name. That includes `ON COMMIT DROP`: the guard never commits, so it cannot tell that one from a table that stays;
- a migration that commits or rolls back, at that file, before the next one runs; it then drops its own schema;
- a changed `search_path`.

One guard runs at a time in a database (an advisory lock), so that the schema which the planted `COMMIT` test saves for a moment is not seen by a second run.

`testDatabaseUrl` takes an optional database name, held to the same rules as `YAARIAN_TEST_DATABASE`.

## Limits

- The guard looks at schemas and at tables, partitioned and foreign tables, views, materialized views, sequences and indexes. It does not see a function, type or extension made in `public`, or changes to roles or other global objects.
- One transaction for all files is not what the server does (it commits after each file). A later file that uses a new enum value, or alters a table with a deferred key check pending, is refused although the server would accept it. The error names the file and says that the guard runs all files in one transaction.
- A migration that commits can leave objects in the guard's database (what it writes after its own `COMMIT` lands in `public`). The next run then refuses that database as not empty; drop it.

## For S2

- Four columns marked for emptying are `NOT NULL` at 042: `accounts.bio` can use the empty string, `accounts.interests` and `accounts.languages` empty arrays; `accounts.terms_version` needs a schema or representation decision.
- Call participants go after room work settles and before the call; `room_cleanup` and `room_provisioning` also reference the call. Messages, calls, consent owners, consents and pair notices go before their friendship. Practice calls go before their talk requests.

## Checks

Run from `services/backend` with `--no-fsModuleCache`, at most 2 workers, on PostgreSQL on this machine.

- `map.test.ts`: 42 passed.
- `src/safety/`: 135 passed (19 files). `src/lock-sites*` and `src/test-db*`: 522 passed (19 files), 72 lock sites, 0 S0 violations.
- Five runs beside `f6b-hold.test.ts`: 47 passed each. Five times two map test runs at once: 42 passed in all ten.
- `consent-receipts.test.ts` and then the map test, with an unmapped `CREATE TABLE IF NOT EXISTS` table planted in migration 042, twice on one database: red both times, naming the table.
- Backend typecheck and workspace lint passed.

Red commit of this last repair, `9497e7d2`: 7 failed and 34 passed on the previous guard (the three `IF NOT EXISTS` / `OR REPLACE` forms, a database that is not empty, the file name in an error, a dropped temporary table, a migration that commits). The view, partitioned-table, lasting temporary table and blank-reason cases were green there and are proved by planted faults, each of which turns the test red.

Not run: the whole backend suite and CI.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
