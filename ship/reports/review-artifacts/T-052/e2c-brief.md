# T-052 E2c: the last five points of the closing function (F-T-052-81 to 85)

E2b passed (`data/reviews/t052-e2b-opus-r1.json` in the main checkout: each finding has its proposed repair; probes `proof`, `neighbour`, `scan` in `ship/reports/review-artifacts/T-052/e2b-opus-r1/`). Before a new caller closes accounts:

**Branch:** `agent/T-052-e2c-points` from `7c7fb6df` (it has E2b and the staff decisions; `staff/decide.ts` uses `AccountKey` too). `npm run build:shared` first. Red test first for each point.

1. **81:** a key is good only while its transaction runs: after COMMIT or ROLLBACK it is refused before any statement, also when the same client begins another one. The place that begins and ends transactions (`transact`, `transactWithin`) knows it; no question to the database.
2. **82:** a hand-made object is refused at run time (only `lockAccountForStatus` can register a key, for example in a `WeakSet` of its module), and the scan refuses every ordinary way to write the cast, renamed imports too. What a person does on purpose with `as any` need not be stopped by the scan if the run time refuses it: then say so and keep the scan simple.
3. **83:** the header's row for the end of a suspension says that a closing that matched nothing must roll back, and why (the sign-ins are gone). Better, if it is short: the function itself makes it impossible to commit after it matched nothing, except for a caller that says it wants that. Choose; if it changes what the replacement does, do not.
4. **84:** a wrapper round a budgeted client keeps the mark, or `wait` refuses a client that it does not know.
5. **85:** the two tests hold what their names say.

Nothing changes for the replacement and for the staff decisions; `replace.test.ts` stays unedited. CRITICAL (`auth/**`). About 130 lines; past 220 stop with the cut. No migration, no change in `packages/shared`.
Two others run server tests: single test files only; at the end the full backend suite once, when no other full suite runs. The rules for commands and the way to finish are those of `h10-brief.md` under `T-051/`; faults with proof that each has loaded. Text `data/pr-t052-e2c-body.md`.
