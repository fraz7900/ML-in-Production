# T-052 S1, one narrow pass on the guard

Branch `agent/T-052-s1-map`, head `e85fae779c538dcc113a0a72e092ad4c4da52215`. Round 2: Opus PASS (T-052.90), Astra FAIL (T-052.89).
Both agree on the facts; only F-T-052-930 is open as a MAJOR. This is the one narrow pass after round 2 (D-269). It touches
`src/safety/erase/map.test.ts` and, only where a line is needed for 1033, `map.ts`. Nothing else. The map's decisions are judged right.

Evidence in the main checkout: `ship/reports/review-artifacts/T-052/e6-s1-r2-astra/` and `e6-s1-r2-opus/` (read only). The work rules
are those of section "Both" of `e6-s1-t1-brief.md`.

## Findings

| Id | Severity | What to do |
|---|---|---|
| F-T-052-930 = 1030 | MAJOR | The guard "keeps migrations inside the active schema" reads SQL text. `SELECT ... INTO public.x`, a nested comment (`/* a /* b */ c */`) and a name built with `format()` get past it. **Stop reading text; look at what the migrations made** (below). |
| F-T-052-1050, 1031 | MINOR | The text scan refuses harmless things (words inside a COMMENT, a function with `SET search_path`). Gone with the text scan. The message names the object that was made. |
| F-T-052-1034 (rest of 902) | MINOR | An empty reason passes for columns without a statistics word. Ask `reason.trim()` of every table, column and key. |
| F-T-052-1033, 1051 | MINOR | "Cleared in an earlier step" also accepts a later one (`messages.text` emptied by `final`). Compare with the order of the steps, written down once. |
| F-T-052-1032 | MINOR | The fixed list `privateColumns` is not compared with the database, so a rename loses the protection. Every name in it must exist among the migrated columns; the message says to carry the protection over to the new name. |

## The check for 930

Suggested way; an equal one is fine if you say why:

- On one connection, in ONE transaction, with a schema of its own as `search_path`: run all files of `migrationFiles()` in order. No
  migration today uses `CONCURRENTLY`, its own `BEGIN`/`COMMIT` or a new enum value, so this works. Then look, roll back, and nothing stays.
- Made by this transaction = visible to it and not to a second connection. Other suites create and drop schemas in the same database at
  the same moment, so read own, then the second connection, then own again, and count only what is in both own reads and not in the
  second. (`xmin = current transaction id` alone is not enough: a `DO` block with `EXCEPTION` has an id of its own.)
- Refuse every such schema, and every such table, partitioned table, materialized view, foreign table, view and sequence whose schema is
  not the suite's own. Leave out the TOAST tables and indexes that belong to the suite's own tables. A temporary table is allowed only
  if it is gone or empty at the end; if that costs more than two lines, refuse it and say so.
- Compare with the schema's name, not with `current_schema()`: a migration could have changed the `search_path`.
- After the last file the `search_path` must still be the suite's own.

## Proof

- Red first, in a commit of its own: the guard as a function that takes the list of SQL texts, so that a test can add one more text.
  Cases that must be refused: `SELECT ... INTO public.x`; the nested comment; a `DO` block with `format()`; a `DO` block with
  `EXCEPTION`; `CREATE SCHEMA`; `SET search_path` followed by a plain `CREATE TABLE`. Cases that must pass: the two harmless ones.
  Use names of your own, never leave one behind, and check at the end that none exists.
- The other three findings: one red case each.
- Planted faults with `--no-fsModuleCache`: the second read taken out; the schema check taken out; each of the three small rules taken out.
- Ten runs of the file while another database suite runs on the same database: always green.
- Then `src/safety/`, `src/lock-sites*`, `src/accept-marker.test.ts`, `src/email-confirmed-at.test.ts`, typecheck, lint; at most 2 workers.

## Limits and order

- About 90 changed lines; the old text scan goes. No assertion is dropped to save lines. No change to a test that is in main.
- Finish S2a first (commit, push, evidence). Then this pass on `agent/T-052-s1-map`, push, and merge it into
  `agent/T-052-s2a-call-facts` (normal merge), run S2a's own tests and the map test there, push. Then go on with S2b from there.
- Tell me the new head of S1 as soon as it is pushed, and go on without waiting.
- Contradictions with this brief: stop and ask.
