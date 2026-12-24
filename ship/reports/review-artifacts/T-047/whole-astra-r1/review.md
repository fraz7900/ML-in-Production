# T-047 whole review at 608f522d

Run from data/t047-whole-astra-r1 with Node 24 and the local test database, one command at a time. To reconstruct, use a clean copy of services/backend at this head, with its installed dependencies available. Overlay src/review-*.test.ts and src/consent/era-extra.ts, src/consent/v3.ts, src/budget.ts and src/rooms/join-check.ts from this scratch directory. The last three have switches for these tests only. Use only the filtered runs listed here. Expected failures are deliberate.

## F-T-047-321

```
node_modules/.bin/vitest run --maxWorkers=1 --no-cache --fsModuleCache=false src/review-offer.test.ts -t 'seals the offer'
```

For just the cap comparison the filter can be 'short seals|clean seals'. The two base cases use the 097613cf body inside the head harness. The head body uses the real holdWait, with COMMIT and standstill delays inactive for these cases. Both use the same route. In short cases the only active fault sets CONSENT_CAPS.lockCapMs to 500 instead of 1000. No induced lateness.

* base clean passed, base short failed in reply with 503 instead of 200.
* clean and short both passed at head.
* 500 failed for missing wait. sealAck failed by 13 ms with the COMMIT reply 100 ms late. sealStand got 503 in round one after a 1950 ms pause, then failed by 17 ms in round two. ack, stand and conn passed. conn delays checkout by 2100 ms in round one.

```
node_modules/.bin/vitest run --maxWorkers=1 --no-cache --fsModuleCache=false src/review-hold.test.ts -t '^(?!.*base ).*seals the offer'
```

Trial with holdWait set to 700 ms. short failed on 503 after release at 716 ms. sealAck failed by 19 ms. clean, ack, stand and conn passed. Keep the short expiry check too if using this as a separate success control.

## F-T-047-322

```
node_modules/.bin/vitest run --maxWorkers=1 --no-cache --fsModuleCache=false src/review-gap.test.ts -t '(first500|always500|control) seals'
```

Delay the first look in round one by 1200 ms. first500 throws an internal 500 before loadThenWarm only in round one. It passed, as did control. always500 failed only in round two. Its first gap was 1202 ms, the next 44 ms. A 503 is a legitimate budget outcome. A 500 is different.

## Other checks

```
node_modules/.bin/vitest run --maxWorkers=1 --no-cache --fsModuleCache=false src/review-182.test.ts
node_modules/.bin/vitest run --maxWorkers=1 --no-cache --fsModuleCache=false src/review-clock.test.ts
node_modules/.bin/vitest run --maxWorkers=1 --no-cache --fsModuleCache=false src/judged-rounds.test.ts
node_modules/.bin/vitest run --maxWorkers=1 --no-cache --fsModuleCache=false src/review-join.test.ts -t 'review '
```

1421 uses the prior Astra era-extra.ts. The first run only delayed checkout correctly because BEGIN arrived as a query object. Corrected the switch and reran both BEGIN cases alone with -t 'BEGIN 1421'. All three clean variants passed, all three extra seconds failed. Clock uses the real barrier with a simulated pool and clock. Each of 500 iterations also checks rejection of a fresh second budget. All five judgedRounds cases passed. For join the second release is 1 s late throughout. The first look is 2600 ms late in round one of late, and pause stops the process 1000 ms after releasing the first lock in round one. Both clean controls passed. All three fresh budgets failed on their recorded limits.
