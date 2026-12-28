## Summary

T-052 S1 inventories the migrated Yaarian schema. This fix pass keeps the agreed erasure dispositions and expands the schema checks. The map now carries index expression definitions, foreign-key delete actions and a closed category for each sampled value. S6 derives its table count set from `goes`.

The exact-path exceptions in `accept-marker.test.ts` and `email-confirmed-at.test.ts` allow the literal map to name the columns. The map source check limits the module to the exported literal map and its types, and rejects imports, executable expressions, re-exports and end conditions hidden in strings.

## Findings and evidence

| Finding | Place | Before and after |
| --- | --- | --- |
| F-T-052-960 | Accept marker and email confirmation scans | The full run reported the map as a writer. Both scans now allow its exact path. |
| F-T-052-930, 902 | Migration source guard | Review showed an unmapped schema could escape the catalog check. Planted schema creation, search path and qualified create/alter statements now fail the source guard. |
| F-T-052-931, 932, 903 | Relation and statistics catalogs | The old guard accepted a materialized view and extended statistics. Both permanent reproductions pass by rejecting the objects. A separate planted foreign table also fails. |
| F-T-052-935, 901, 902, 936 | Column and expression statistics guards | The old guard accepted a sampled bio and missing words for an `inet` and a domain over JSONB. The permanent reproductions pass. Independent checks reject protection relabeling, an enabled handle expression and an unknown sampling category. |
| F-T-052-933 | Index expression catalog | A replacement expression in the same index slot went unnoticed. The permanent reproduction now gets the expected expression mismatch. |
| F-T-052-937, 903 | Foreign-key catalog | The old guard accepted an altered delete action on the same link. The permanent reproduction now gets the expected FK mismatch. |
| F-T-052-934, 900 | Map source guard | The old guard accepted a predicate string. The permanent reproduction rejects it. Separate plants reject a re-export and a mixed-case condition embedded in otherwise valid map data. |
| F-T-052-904, 907 | Map types and step guard | The old guard permitted a retained column in a disappearing table. The permanent reproduction rejects it. Earlier emptying includes resetting the consent counters. |
| F-T-052-908, 939, 938 | Map sampling reasons | Staff codes are linkable and countable. LiveKit values reach the inbox before Yaarian validates their identifier shape, so the sampling rationale records the exclusive-use deployment assumption. |

Test-first commit `3d403caa` ran the six existing map tests successfully and reproduced all nine misses. Additional planted fault diagnostics and the runner are under `data/t052-s1f/`.

## Checks

- Vitest from `services/backend`, with `--no-fsModuleCache --maxWorkers=2`, ran the requested safety, lock-site, accept-marker, email-confirmed-at, auth, calls-warmup-consumer and `pr1*scan` suites. All 1,013 tests in 60 files passed, with zero S0 lock violations. The complete command is in `checks.sh`, with output in `checks.log`.
- `npm run typecheck`, `npm run lint` and `git diff --check` passed.
- The full backend run is left for the orchestrator as instructed.

## Deferred

S2 will change `accounts.terms_version` and add the erasure fields. S6 will handle the linked invitation cap, receipt hash, pending inbox rows and opaque-ID samples. S1 does not alter migrations, the project dependencies or erasure runtime behavior.
