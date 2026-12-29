# T-056 J3 fix 2 (D-625)

From `5796c1b267aafa4c14940eb01e24e4f6dded9045` to `cc52daa0ea579eb6977e440df11adc913cc8a53c`. Tests only:
28 lines added, 3 removed (the brief said about 25). Database `yaarian_t056j3_test` on 5433, slot a, 2 workers.
"probe" runs are expected to fail: the planted refusal fails the test itself. What is checked is how soon, and that
nothing stays out. `faults.config.mjs` is Opus's with `bothFailAtOnce`, `bothFailLate`, `twenty` added;
`probes.config.mjs` is Astra's with its root set to this folder.

## F-T-056-723

| Run | Faults | Result |
|---|---|---|
| before, `red-occ15.log` | occ15, second refused by PostgreSQL | hook timeout 15 s, 228 s in all |
| before, `red-reverse.log` | Astra `reverse` (second refused at once) | 0 registered at clean-up, hook timeout 15 s |
| after, `after-occ15.log` | the same | no timeout, 1.8 s, 15 times "still out 0" |
| after, `after-reverse.log` | the same | 1 registered and released, test ends in 75 ms |
| `order-firstAtOnce` | first refused at once | ends at once (run 1.4 s), still out 0 |
| `order-firstNatural` | first refused by PostgreSQL | run 1.4 s, still out 0 |
| `order-firstOtherLate` | first refused, other starts 150 ms later | run 1.6 s, still out 0 |
| `order-firstOtherSlow` | first refused, other got then held 150 ms | run 1.6 s, still out 0 |
| `order-secondLate` | second refused after 150 ms | run 2.0 s, still out 0 |
| `order-bothAtOnce`, `order-bothLate` | both refused, at once and late | run 1.3 s and 1.8 s, none got, still out 0 |

## F-T-056-720: `tells all who wait when the sum asked anew fails`

| Run | Faults | Result |
|---|---|---|
| `sum-none` | none | green |
| `sum-late1400` | second key answer 1.4 s late, each waiter drops the common sum | red: 3 sums, not 2 |
| `sum-late2400` | the same, 2.4 s | red: 3 sums, not 2 |
| `sum-eachOwn` | own sum for each caller | red: 2 sums while held, not 1 |

## Whole file, repeats, checks

| Run | Result |
|---|---|
| `whole.log`: `receive.test.ts` | 66 of 66 |
| `twenty.log`: the two sum tests and the tests that use `occupy` (5 cases), 20 times each | 5 of 5 |
| `typecheck.log`, `lint.log` | exit 0, exit 0 |

Not run: the other test files and the full suite (only `receive.test.ts` and `test-receive.ts` changed; `occupy` is
used only in `receive.test.ts`).
