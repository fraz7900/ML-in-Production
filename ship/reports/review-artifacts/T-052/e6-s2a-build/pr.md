## Summary

S2a stores the kind, time, answered flag and caller from the same authorized call read that supports a new report. The staff view reads those facts from the report even after the call row is removed. Legacy reports with only a call reference keep the existing “not stored” result.

The route test uses Asia/Kathmandu connections and verifies the stored timestamp to the microsecond. It covers answered and unanswered calls, preservation after call deletion, legacy backfill and the all-or-none, call-reference and call-party checks.

## Migration lock and data work

- The first ALTER acquires Access Exclusive on reports. Nullable column additions and the initially unvalidated check are catalog changes without a scan or rewrite.
- The backfill joins reports and calls. The planner can read both tables in full. Only matching reports get new row versions. The statement reads calls without taking a row lock on them.
- Validation reads reports once under the already-held Access Exclusive lock and performs no rewrite. The final constraint is validated before commit.

## Existing test fixture

`src/staff/read-shape.test.ts`, “gives out no value of any other column, row or account”, seeds and preserves the four new facts. Marker injection and assertions remain in place. The existing `src/staff/truth.test.ts` case “opens a report whose call is no longer stored” is unchanged.

## Fault evidence

| Planted change | Red test and diagnostic |
| --- | --- |
| Use creation time alone | Answered route test received `exact: false` |
| Store the callee as caller | Route test received the wrong `call_caller` |
| Omit legacy backfill | Backfill test received `call_kind: null` for a surviving call |

The three original tests failed on missing captured/backfilled values before the implementation. The separate fault logs retain the recorded assertion failures.

- `src/staff/report.test.ts` seeds the copy for the directly inserted answered call report.
- `src/staff/rest.test.ts` seeds the copy for the directly inserted unanswered call report.
- `src/report-evidence-migration.test.ts` expects the four new facts to be null on legacy message and profile reports.
- `src/staff/store-migration.test.ts` includes the four null facts in its whole-row comparison for legacy profile reports.

Initial scoped run: 1,513 tests passed and four older fixtures failed. The approved updates above keep their existing assertions.

The four updated files then passed all 20 tests. Typecheck and lint passed after the fixture updates. The three fault runs and the scoped command are in `data/t052-s2a/`. The full backend suite was left to the orchestrator. The assigned test database was dropped.

Ordinary merge `261365b040b1d190336c1ce281785406534dbad4` brings in the pushed S1 catalog repair `3d222b2a0163f5b3285c9e398f83dc91840ee349`. The merged branch passed all 60 checks in the eight map, route, staff and migration test files listed in `check-merge.sh`. Typecheck and lint passed at the merged head.
