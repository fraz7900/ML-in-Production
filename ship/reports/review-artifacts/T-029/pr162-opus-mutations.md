# PR #162 (T-029 S5a) Opus round-1 mutation log, head 7385e5f

All runs are single files on scratch copies of `services/backend` (src + migrations), against the compose Postgres.

| Mutant | Change | Result |
|---|---|---|
| HEAD | none | call-refs-migration 2/2, call-refs-reports 9/9, lock-sites.safety-s5a 8/8; calls-keyed-lockcall + calls-s3a-round1 + pr159-opus 25/25; join-schedule + pr145-r2-{astra,opus}-scan + lock-sites* 240/240 (12 files); backend 86/86, calls-keyed-create 6/6, rooms-s4 12/12; typecheck and eslint clean |
| M1 | 022: `REFERENCES calls(id)` (FK back to calls) | KILLED: H-104 (the mint is `coupled`, line 87), report-FK-vs-call-FU, migration FK-target assertion |
| M2 | report route back to `lockAccounts(db, me, target)` | KILLED: pr159-opus 1801, calls-s3a-round1 1641 (the `report` case is the only failure), H-104, the "account rows free for NKU" row, S0-11 |
| M2 on calls-keyed-lockcall | same | not killed, as expected: the re-targeted control no longer involves the report |
| M4 | `shareAccountRows` removed from `lockCall` (calls/routes.ts:69) | KILLED: the re-targeted calls-keyed-lockcall legacy-consent-GET control |
| M5 | `shareAccountRows` removed from the report route | KILLED: the D-225 legacy-FU deadlock guard in call-refs-reports |
| M3 | 022: `LOCK TABLE calls IN SHARE MODE;` removed | SURVIVED all committed tests. Killed by `pr162-opus-2321-backfill-concurrent.test.ts` (an in-flight call is missing from call_refs) -> F-T-029-2321 |
| S0-11 probes | report route + extra `lockPairKeys(..., "exclusive")`, + `lockMembership`, + call `FOR UPDATE` | S0-11 and all S0 rules return []: `pr162-opus-2322-s011-gaps.test.ts` 3/3 red at head -> F-T-029-2322. (A call `FOR KEY SHARE` probe is caught, by S0-8 only.) |
