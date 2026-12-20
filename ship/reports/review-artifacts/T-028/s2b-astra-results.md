# T-028 slice 2 PR 83 review

Reviewed a7edf81...05e9730b438bbf3c9d8be42518af5dff41fd1f37. The fix brief comes from 872d0f1 and the addendum from 1b0358e. All tracked edits are under services/backend. The diff changes 290 production lines, 45 fixture lines and 767 test lines. One critical area. The settings assertion in backend.test.ts now also requires revision 3. No tracked test was removed relative to a7edf81. The migration test and four additional receipt cases first appear with implementation.

In isolated exports from projects/yaarian, npm ci --ignore-scripts (23 moderate advisories), npm run typecheck, npm run lint and YAARIAN_DB_TESTS=1 npm run test:m1 passed. Shared 266, backend 136, mobile 250 passed and 15 todo. No root or hosted CI run in this review.

Using the same locked dependencies and built shared package, run YAARIAN_DB_TESTS=1 npm test -w @yaarian/backend -- src/consent-receipts.test.ts --reporter=verbose at c90e03a and ac2235e. All 19 then all 20 failed before the feature, including 901 on the latter. The missing v2 endpoint returned 404 during setup. The seven s2-fix1-worker-mutations.py controls at head triggered the expected assertion failures in 301/601/602 (5), 302/606 (2), 603 (1), 604 (1), 302/605 (1), 607 (2) and 901 (1). Retirement used the real block route and a persisted removal marker for unfriend. The base lacks an unfriend route.

## Reproduction

Use a fresh disposable 05e9730 export for each Python script. Keep all artifacts adjacent. Run python3 -B with the script path from the export root, after the locked install and shared build, with the test stack running. Scripts change only the disposable backend copy and run with isolated schemas.

- s2b-astra-check.py covers 1001, 1002 and 1004. The migration test passes despite an added statement clearing three account fields. It passes with 013_later.sql and fails with 999_noop.sql on schema_migrations_pkey. A separate control including 010 from main passed. The 901 schedule accepts a new receipt minted from the original generation. Using CallSettingsState as settings PUT parser passes 94 receipt and backend tests. The settings probe below then fails with 200 instead of 400.
- s2b-astra-identity.py inserts s2b-astra-probes.ts into a new identity.test.ts and changes only queued friend dispatch, resealing the same snapshot after successful authorization. All 24 original tests pass and 1002 fails the string comparison. The script restores routes.ts.
- In that restored export run YAARIAN_DB_TESTS=1 npm test -w @yaarian/backend -- src/identity.test.ts -t '100[234]' from projects/yaarian. 1002 and 1004 pass. 1003 fails at 503 versus 500 with an unchanged watermark and the expected internal error body. The probe simulates an unavailable rate store without stopping the stack.
