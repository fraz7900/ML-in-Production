# Astra A6d, 39b4afe8

From projects/yaarian/apps/mobile after building shared, run the new probes with

    timeout 150 ../../node_modules/.bin/jest --config ../../../../data/astra-a6d/jest.config.js --runInBand --testPathPatterns="astra-a6d/(deletion|orders|pairs|sleep|question|invitations)" --noStackTrace

Results in results.log. Ten intentionally red rows, eight passing controls or observations.

- deletion, F-T-048-487. Actual navigation, held Accept and request list, first deletion reply lost, automatic retry. The Accept case closes the old socket immediately. The frame case models native closure pending.
- orders, F-T-048-486, 492 and 493. Stale inbox event after a lift and the two opposite status races.
- sleep, F-T-048-491. Startup with a due expiry. A simulated wall clock jump represents sleep while timers are paused. Rejection and timeout both miss the status read. With no foreground event the control sends it.
- invitations, F-T-048-477 impact. Observations of the real owner and HTTP client with a small serial model of replace.ts and deletion. The model does not test database concurrency. The simulated user may enter two different valid codes. A successful deletion between two deliveries frees the installation. The order with two redemptions creates two accounts sequentially, never concurrently.
- pairs, F-T-051-359. The two intended statuses and the contradictory 503 cases.
- question, F-T-051-360. Earlier refusal heard after a rollback and retry.

Shared fixtures, config and earlier tests come from T-048/astra-a6 and T-051/astra-a7a. To run the earlier cases selected for this review use

    timeout 150 ../../node_modules/.bin/jest --config ../../../../data/astra-a6d/jest.config.js --runInBand --testPathPatterns="astra-a6d/(session|renew|phone|update|register)" -t "351|352|361|425|441|442|447|450|236|238|239|246|256|registration forgets|first try"

No tracked edits. The full app suite passed across two runs, including an approved serial rerun of the five suites affected by the sandbox. Mobile typecheck and ESLint of App.tsx, src and __tests__ passed. The custom probes use React and stand-ins for transport, storage and native services. Copy the source files, log and this note together without cache/.
