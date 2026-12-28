# T-052 S1 round 2, Astra

**FAIL** at e85fae779c538dcc113a0a72e092ad4c4da52215. The single gating issue is F-T-052-930. No current migration creates the forgotten copy. The test accepts a future migration that does.

## Reproduction

From this worktree root with its installed dependencies, local services and a fresh yaarian_t052s1r2a_test, run `node data/t052-s1r2-a/verify.mjs select-into nested qualified`. This creates only synthetic data. Each run tests a separate 043_review.sql in a backend copy. After each green copy case the runner opens a new connection after Vitest exits and reads the persisted row. The observations stand in verified.json. The direct qualified CREATE control fails with an assertion. Drop the assigned database with `node data/t052-s1r2-a/drop.mjs` before repeating.

The scan at map.test.ts lines 90–103 looks only for specific statements and removes block comments up to the first terminator. The catalog queries look in the suite schema. The two green migrations below each follow the synthetic account insert in verify.mjs.

```sql
SELECT bio INTO public.review_snapshot_again FROM accounts;
```

```sql
CREATE /* snapshot /* temporary */ for analysis */ TABLE public.review_nested_again AS SELECT bio FROM accounts;
```

Both tables survive the suite's schema removal with the synthetic value. This violates S1 acceptance point 2. I kept ID 930 and linked the overlapping part of 903. Under review protocol section 4 this goes to the human.

## Other checks

- `git diff 078b74bf e85fae77` and the individual commit diffs cover four files, 254 additions. All nine new tests failed with six existing tests passing at 3d403caa. The sole change to their cases in e85fae77 is the required typed sampling tuple. The old exemption assertion went away with both count fields. The checks for mapped objects, reasons, steps, statistics and plain data otherwise remain or became stricter.
- `node data/t052-s1r2-a/compare.mjs` compared table and column dispositions, explicit steps, protected flags, links, expression slots and the count set. Same 29 tables, 211 columns, 34 links, eight slots, 14 counted tables. All current column reasons are populated.
- The expression definitions agree with 001, 027 and 031 and with the migrated catalog. Migration 018 has one cascade from writers to operations. The other 33 links use no action. The writer UUID is separate from high and last_off, both bigint. The staff codes match 037, the external inbox qualification matches intake, and the 12 columns plus one expression match 042. I found no wrong changed disposition or sample category.
- `bash data/t052-s1r2-a/checks.sh` passed npm run typecheck, npm run lint and 651 tests across 39 files, including erase-migration. See scoped.log. No overlap with fault runs.
- `node data/t052-s1r2-a/faults.mjs` ran the independent cases. The scratch copy lacked tsconfig.base.json, producing Vite warnings. `node data/t052-s1r2-a/verify.mjs` repeats with that file, separate table names and one extra ordering case. Use verified.json and verify-*.log as primary evidence. Each invocation uses --no-fsModuleCache and --maxWorkers=2. Multiple failures for a single planted catalog object can occur because a later regression test sees that object first.
- The two exceptions match only safety/erase/map.ts. A sibling containing the digest and, separately, an email writer failed the respective scan. Literal data cannot execute either operation. The new source check caught a re-export and a predicate within a mixed-case string.
- s2.sql is a representative combined schema exercise with illustrative names and reset values. It checks compatibility with the proposed additions, not implementation of S2. No filled-data backfill, runtime behavior, lock timing, later erasure steps or full server suite was tested. The orchestrator owns the full run.
