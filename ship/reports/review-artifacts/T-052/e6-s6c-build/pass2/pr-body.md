test(yaarian): hold what the reviews of the erasing steps named, and one retry (T-052 S6c)

The reviews of S2b, S4, S5, T2 and T4 passed and named true properties that no test held. This adds those tests, one lock-scan rule, one small repair and two README sentences. It has to be in before `ERASING=all` can be switched on (S6b).

## What behaves differently

One thing (F-T-052-1360): when a batch of the call step does not fit in its time (`57014`), the step tries once more, in a new transaction, with one call. What still fails is thrown as before. One call of the step now makes at most three attempts (one time-out and up to two lock failures, or two time-outs and one lock failure), so it can last about three times its limit (measured 2.9 s), waits for a connection not counted.

## What else changes

- Tests: consent step's limit and lock order (1321, 1322, 1601), the profile step's 672 hours and its words in the map (1400, 1401), the call step's last delete and how its attempts are counted (1362, 1603), four properties of the staff question (1480), a retry in the staff test's `erase()` helper (1482), the deletion during a ringing call (1300).
- Lock scan: `lockErasePair` only in `db.ts` and the call step, only as the exclusive key of the pair, and the helper must be found (1361, 1604).
- README: a deleted person who comes back gets a linked code (1481). There is no time limit on this: the handle stays after the profile is erased. An account deleted while suspended or banned gets none until that is lifted (1605).

## Test plan

- [x] `src/safety/`, `src/staff/`, `src/lock-sites*`, the README tests
- [x] typecheck, lint
- [x] each row's fault planted alone, red; green without it (row 9 is a helper, row 11 has no test)
- [ ] full backend run (orchestrator)

No package, no migration, no change in `packages/shared`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
