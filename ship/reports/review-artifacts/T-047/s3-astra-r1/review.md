# T-047 S3 review at 3dd5dbea, base 097613cf

Scratch working directory is data/t047-s3-astra-r1 under the worktree. Copies of the backend src and migrations sit beside a module package.json and a symlink to ../../projects/yaarian/node_modules. Use Node 24 with test Postgres. The commands below deliberately run failing controls. No customer data, load generators or changes in the checkout are needed.

## F-T-047-181 and F-T-047-183

```
node_modules/.bin/vitest run --no-cache --maxWorkers=1 src/pr139-r2-repro.test.ts src/base-join-removal.test.ts src/normal-join-removal.test.ts src/join-removal.test.ts -t 'successive lock waits|timeout with an uncertain listing'
```

In the scratch rooms/join-check.ts, set left in limitWaits to 650 and replace the decision waitForPhase deadline argument with deadline + 5_000. This gives each SQL wait 650 ms and removes the overall deadline from contention. Run the uncertain-listing test with each of these schedules.

| Source | Release a, b in ms | Actual result |
|---|---|---|
| normal-join-removal.test.ts, unchanged head | 150, 700 from observed wait | Red, 204 instead of 503 |
| base-join-removal.test.ts, base with b 160 ms late | 450, 1060 from before post | Red, 204 instead of 503 |
| join-removal.test.ts, head with b 160 ms late | 150, 860 from observed wait | Green, mutant survived |

There is no delay of the observer in any of those cases. The release delay models the second rollback or its timer running late. A second wait of about 710 ms times out even with a per-wait budget. A deterministic check of the remaining time assigned to the second wait would distinguish the two implementations.

In pr139-r2-repro.test.ts insert if (index === 0) await delay(2_600) just after the first COMMIT. The era barrier code is unchanged in this run. The later child controls are inactive without REVIEW. Red at line 45 after 6024 ms with "no lock wait seen on friendships". Child and parent are separate processes. The child can legitimately time out while its parent is descheduled. The base also required seeing both waits and allowed even less time for the second observation.

## F-T-047-182 and other controls

```
node_modules/.bin/vitest run --no-cache --maxWorkers=1 src/base-pr139-r3-repro.test.ts src/pr139-r3-repro.test.ts src/old-r3.test.ts src/lock-r2.test.ts src/stale.test.ts -t '1421: the plain read|1161: a startup|the reset statements keep|at a changing generation'
```

In consent/era-extra.ts change only the readStoredEra argument in enforceEraBarrier from deadline to deadline + 1_000. Both base-pr139-r3-repro and pr139-r3-repro import this copy. The 1421 base test rejected 1503 ms against 850 ms. Head passed the same fault. Both reset tests passed as expected. These are the three passes of eight selected tests.

Other controls turned red as intended. In old-r3 the initial read has a separate 12 s deadline and resetConsent omits restoring statement_timeout. The held read took 5508 ms and the reset failed with 57014 in pg_sleep. In lock-r2 the plain read uses FOR UPDATE and 1161 failed with 55P03. In stale the generation guard was removed and the promise resolved denied instead of rejecting.

## Child controls

```
node_modules/.bin/vitest run --no-cache --maxWorkers=1 undefined
```

child-r2 and child-r3 select a scratch-only REVIEW switch in consent/era.ts for each child. perWait gives each lock 5000 ms, noStatement disables the statement timeout, mapping moves the initial read outside the catch. No extra delays.
