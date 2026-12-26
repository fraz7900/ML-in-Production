# Probes of part Q (A7k, A7k2, A7m), fresh Opus, round 1

No tracked file is changed. The real app with the real React; `hij/` and `phone2` run in virtual time. `git switch --detach <head>` and `npm run build:shared` first.

From `projects/yaarian/apps/mobile`:

- a probe: `../../node_modules/.bin/jest --config ../../../../data/app-last-q/jest.config.js --runInBand --forceExit --testTimeout=60000 --verbose --testPathPatterns='app-last-q/q/practice.test'`
- faults, one by one, on the app's own tests: `APPSIDE=1 FAULTS=k6,k7 TESTS='__tests__/a7kGuards.test.ts$'` before the same command with `many.config.js` instead of `jest.config.js` and without `--testPathPatterns`. Each prints `fault X put in Y`.

| File | Head | Red there |
|---|---|---|
| `q/practice.test.ts` | 3eaee613 | 3 rows: F-T-052-454 (green at 45e9a5ed and 9c5c6210) |
| `q/touch.test.ts`, `q/finger.ts` | 3eaee613 | 4 rows: F-T-052-411 |
| `q/reads.test.ts`, `q/reads2.test.ts` | 3eaee613 | F-T-052-455, 456, 416 |
| `q/dead.test.ts` | 3eaee613 | none: the first 401 ends everything |
| `q/block.test.ts`, `q/block2.test.ts` | 9c5c6210 | F-T-048-628, 627, 630; "both taps in one tick" is a note, not a finding |
| `q/report.test.ts` | 9c5c6210 | F-T-048-577, 578, 579, 626 |
| `q/late403.test.ts` | 78da5184 | F-T-048-565 |

Copies of older probes with labels adapted to the new look: `a10/` (T-052/astra-a10), `a11/` (T-048/astra-a11), `hij/` (T-048/a7hij-opus-r1). Red there for old reasons: `a11/check` D-528 (changed by D-540), `a11/return`, `a11/offline` (later slices), `hij/report` T12 (its first tap on Block falls into the new guard), `a10/clock`, `a10/entry` (its own path).
