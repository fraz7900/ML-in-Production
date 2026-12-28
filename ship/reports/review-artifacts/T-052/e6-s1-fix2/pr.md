## S1 narrow follow-up

The migration guard now runs the migrations in a transaction under a fresh schema and rolls it back. It compares two catalog reads on the migration connection with an intervening read on a second connection. This identifies objects made outside the test schema, including objects made in a subtransaction. It also checks the final search path. Temporary schemas and objects are refused.

The test requires a reason on every table, column and foreign key, checks that a column's clearing step precedes removal of its row, and detects a protected column that disappears or is renamed. The erasure map's decisions and the older source scans are unchanged.

| Finding | Evidence |
| --- | --- |
| 930, 1030 | Rejects SELECT INTO, the nested-comment case, dynamic DDL, a subtransaction, a new schema, a table created after changing the path, and a path change without DDL. The tests require the object or setting name and verify the fault objects are gone after the check. |
| 1050, 1031 | Accepts a comment mentioning schema creation and a function's local search-path setting. |
| 1034 | Rejects a blank reason even on a timestamp column with no statistics word. |
| 1033, 1051 | Rejects a clearing step scheduled after table removal. |
| 1032 | Rejects changing a protected column's name without transferring its protection. |

Red commit `37ff277b`: 11 failed and 17 passed on the previous guard. The repaired focused run passed all 28 tests. See the fault logs for the proof that removing either catalog check, the final path check, or any of the three small rules makes the corresponding test fail.

All ten overlap runs passed, each running the map tests alongside `f6b-hold.test.ts` against the same database with two workers. Each run passed 33 tests. Typecheck and lint passed.

The wider safety, lock, accept-marker and email-confirmation run passed 661 tests in 38 files with zero S0 violations.
