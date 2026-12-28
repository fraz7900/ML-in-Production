# T-052 S1 Astra delta review

**PASS** at `997675bb9a956f23bce69dc1532e12d3e8bf08cb` from `3d222b2a0163f5b3285c9e398f83dc91840ee349`. The slice base is `27f2f4440073a7f1bb05e019b8bc930d3cbaa705`. D-594 has no new gating finding here. The JSON records the dispositions for F-T-052-1070 through 1074 and the two new MINOR findings 1220 and 1221. I read the current Opus findings after my independent first pass.

## Guard behavior and concurrency

1. I added the round-three SQL to 042, ran consent-receipts (32 passed), and queried to_regclass in the ordinary database. It returned t052_bio_log_two. The full map run failed 5 of 42, including the guard naming public.t052_bio_log_two. A repeat of that one case also failed by name. The other four failures are downstream cases expecting harmless text or a path error under otherwise valid migrations. Both attempts left the guard empty. See ci.patch, other-first.log, ci1.log and ci2.log.
2. No new false green for an ordinary migration within the stated scope. The final catalog sees the guard's own uncommitted objects. It excludes system schemas and checks temporary relations independently. A leftover schema and a table saved after COMMIT each produced a refusal naming the guard database and the objects. This is enough to recover after verifying ownership. The suffix overlaps valid ordinary names (1220). Saved types and functions are the known 1203 exception. I simulated the interrupted state with a saved schema and table instead of killing a process.
3. Both assigned pairs were absent initially. Both concurrent first starts on A passed 42 each. race.cjs delayed guard CREATE attempts by 1.2 seconds but the success logs do not prove which backends issued CREATE or which duplicate code occurred. Source handles both 42P04 and 23505 in the existing helper. A and B together passed 42 each, then two runs sharing A passed 42 each. Map with f6b-hold passed 47. Each ordinary database had only the allocator sequence, table and index after clean runs. Both guards had zero non-system relations and neither pair had a guard lock left.
4. The lock is session-scoped, per database and per check, through rollback and cleanup. Its 786195052 key differs from migrate's 786195022. The dedicated client is destroyed in finally. I observed one actual waiter in pg_locks, released its holder, finished and reacquired. Two artificial eight-second checks serialized in one case exceed Vitest's 15 s test budget, as expected. This illustrates the bare timeout in 1201. Acquisition is inside the test, so the beforeAll timeout covers database setup and file loading, not this lock. My extra check covers the missing proof in 1202 only in scratch. Normal overlaps passed.
5. The no-argument path passes process.env explicitly to the same validator whose default is process.env. Calls still strip options and use the checked pathname. The named path uses the same validator, restricts the alphabet and length and requires the suffix and exclusions. Eleven bad explicit strings were rejected. I verified both actual database names with current_database(). A name cannot choose a non-test database under the naming convention. The convention cannot establish who owns an otherwise valid test name.
6. The new ordinary fixtures use random names, one SQL request each, then finally drops their own object on assertion failure. The six-table setup is a single implicit transaction. The forced rejection left no astra_fixture. None of the reviewed neighboring suites depended on these random objects. A process killed after a committed CREATE or a failed cleanup can still leave an ordinary fixture. The guard uses a separate database. The ordinary leftovers shown by extras are my deliberate pre-saved objects and the CI reproduction.

## PR and test comparison

The map totals checked to 29 tables, 211 columns, 34 keys and 8 expressions. The four NOT NULL columns and the stated foreign-key order match the migrated catalog. I read the storage and literal-data claims in the scope of the specified checks. The previously reported line 37 correction (1203) is necessary. Ownership assumes no overlapping names (1220). The setup omission in the README is already 1200. I did not re-run the builder's historical red commit or certify its run counts independently.

Compared both 9497e7d2..997675bb and 3d222b2a..997675bb. No original case or assertion was lost. The seven older negative forms, two harmless texts, path check and cleanup checks remain. The COMMIT fixture skips the real migration prefix so an unrelated outside object cannot be made durable by the intentional commit. It still commits real DDL under the guard schema, requires the exact first file diagnostic before 901 and checks the catalog under lock. The independent commitfile probe included the real prefix. The table, key, view and partition cases ran in the green suite. The builder's faults-final.log shows 1, 1 and 3 failures respectively for removing the two reason checks and narrowing to ordinary tables.

## Reproduction

Use this folder at data/t052-s1r4-a in a disposable worktree at the reviewed head with the assigned localhost test names available. Run from the root. checks.mjs invokes Vitest from services/backend with --no-fsModuleCache --no-cache, one or two workers and YAARIAN_DB_TESTS=1. Only run the fault modes with the corresponding saved patch applied in isolation. Restore the files afterward.

- `node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/t052-s1r4-a/checks.mjs start` ran the three pairs and the neighboring suite. Logs first1/2, pairA/B, same1/2 and beside.
- `projects/yaarian/node_modules/.bin/tsx data/t052-s1r4-a/verify.mts` checked the names, locks, counts, nullability and references.
- The same checks.mjs command with `scope` ran 135 safety tests and 550 scans and helper tests. All passed. See safety.log and scans.log. Backend `npm run typecheck` and workspace `npm run lint` both exited 0.
- With ci.patch only, use checks.mjs mode `ci` for the 1070 replay above.
- With extras.patch only, use checks.mjs mode `extras`. Each tag is a separate invocation with one selected test out of 56. For 1220 alone select `-t "astra collision"` in map.test.ts using the A database. Each tag has a matching log.

| Probe | Result |
|---|---|
| sequence, archive, matview | Each red by name despite the pre-saved ordinary object |
| alter | Red naming public.astra_transfer after SET SCHEMA |
| rollback | Red at 900_fault.sql after ROLLBACK then BEGIN |
| dirty, commitfile | Red naming astra_interrupted and public.astra_escaped respectively |
| lasting, dropped | ON COMMIT DROP red by name, explicitly dropped green |
| wait, slow | Observed waiter green, forced long case timed out |
| enum | Red with file, transaction explanation and underlying error |
| forced | Intentional failed assertion, ordinary fixture gone afterward |
| collision | Red naming the allocator sequence and advising a drop |

I did not run the whole backend or CI, test a real process kill, or repeat the settled erasure policy review. The scratch logs intentionally include red fault runs. The worktree's pre-existing .vitest/ folder was left alone.
