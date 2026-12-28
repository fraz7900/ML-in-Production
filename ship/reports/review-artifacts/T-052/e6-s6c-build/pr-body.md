test(yaarian): hold what the reviews of the erasing steps named, and one retry (T-052 S6c)

The reviews of S2b, S4, S5, T2 and T4 passed and named true properties that no test held. This adds those tests, one lock-scan rule, one small repair and one README sentence. It has to be in before `ERASING=all` can be switched on (S6b).

## What behaves differently

One thing (F-T-052-1360): when a batch of the call step does not fit in its time (`57014`), the step tries once more, in a new transaction, with one call. What still fails is thrown as before. One call of the step can therefore last about twice its limit; S6b's loop counts with that.

## What else changes

- Tests: consent step's limit and lock order (1321, 1322), the profile step's 672 hours and its words in the map (1400, 1401), the call step's last delete (1362), four properties of the staff question (1480), a retry in the staff test's `erase()` helper (1482), the deletion during a ringing call (1300).
- Lock scan: `lockErasePair` only in `db.ts` and the call step, and only as the exclusive key of the pair (1361).
- README: a deleted person who comes back gets a linked code (1481). There is no time limit on this: the handle stays after the profile is erased.

## Test plan

- [x] `src/safety/`, `src/staff/`, `src/consent*`, `src/calls/`, `src/lock-sites*`, the README tests: 113 files, 1676 passed, 3 skipped
- [x] typecheck, lint
- [x] each row's fault planted alone, red; green without it (row 9 is a helper, row 11 has no test)
- [ ] full backend run (orchestrator)

No package, no migration, no change in `packages/shared`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
