# T-047 S3 Astra round 2 at 8fc93ab2

Run from data/t047-s3-astra-r2 with Node 24 and local test Postgres. Each command intentionally includes failing controls. To reconstruct from the saved artifacts, use a scratch copy of the head backend src, migrations and package.json with the installed Yaarian node_modules linked at the scratch root. Overlay src/review-*.test.ts and the four copied modules below. No changes to tracked files.

## F-T-047-182

```
node_modules/.bin/vitest run --no-cache --fsModuleCache=false --maxWorkers=1 src/review-182.test.ts
```

Both cases use the R1 consent/era-extra.ts unchanged in src/consent. Only the initial read gets deadline + 1000. Both delay connect by 1100 ms after the deadline is chosen and before issuing SQL. The test keeps its normal holder and all assertions. Base 097613cf failed at 1503 ms against 850. Head passed. With a 2000 ms budget, roughly 900 ms remain at checkout. The faulty server sets about 1900 ms and a statement timeout about 2150 ms. Both fit the static caps of 2000 and 2250. The result still arrives inside 3500 ms. The same late head case passed in review-read alongside its clean control. This is the same R1 fault, independent of disabled timeouts or late parent polling.

## Other commands, one at a time

```
node_modules/.bin/vitest run --no-cache --fsModuleCache=false --maxWorkers=1 src/review-join.test.ts
node_modules/.bin/vitest run --no-cache --fsModuleCache=false --maxWorkers=1 src/review-read.test.ts
node_modules/.bin/vitest run --no-cache --fsModuleCache=false --maxWorkers=1 src/review-cleanup.test.ts
node_modules/.bin/vitest run --no-cache --fsModuleCache=false --maxWorkers=1 src/review-sample.test.ts
```

- Join uses R1 rooms/join-check.ts as src/rooms/join-perwait.ts. Correct code passed all three. The mutant returned 204 at 700 ms. The 860 and 1700 ms releases exposed 650 ms against ceilings of 496 and 497.96 ms.
- Read uses era-extra and R1 consent/era-old.ts. Immediate extra failed at 3000 vs 2000, old failed at 5513 vs 3500. Immediate clean, late clean and late extra passed.
- Cleanup injects an invalid polling column or a never-settling response promise. Both failed as intended. Both logged listener listening false and two clients marked for release. The silent case reached the explicit assertion at about 10.8 s.
- Sample uses R1 consent/era-lock.ts, era-old and era-extra. Clean 1161 and reset passed. Row lock and omitted timeout restoration produced 55P03 and 57014. The immediate extra second failed at 6000 vs 5000 and 2500 vs 1500.

The initial sandboxed join command stopped at PostgreSQL connect EPERM. The same command ran with local database permission. Five completed single-file runs, 21 cases. No load or full-suite runs.
