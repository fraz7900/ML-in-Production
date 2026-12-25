# T-052 E2b: the closing function made safe for its next callers (F-T-052-61 to 66)

E2 passed (`data/reviews/t052-e2-opus-r1.json` in the main checkout: read the six points and their repairs; scripts in `ship/reports/review-artifacts/T-052/e2-opus-r1/`). The first new callers, a staff command and later the deletion, come next. What is a comment today becomes something that a builder cannot miss.

**Read:** `auth/close-account.ts` and its test whole, `auth/replace.ts`, `db.ts` (`lockAccountForStatus`), `budget.ts`, `lock-sites.ts` with its tests.
**Branch:** `agent/T-052-e2b-safe-callers`; the base is in my message. `npm run build:shared` first. Red test first for each point.

1. **61, the account key:** a caller cannot forget it. Best: `closeAccount` takes proof instead of an id, for example the value that `lockAccountForStatus` returns for exactly this account in exactly this transaction (a branded type that nothing else makes); then the compiler says it. If that reaches too far into other callers of `lockAccountForStatus`, use a rule in the scan: every file that calls `closeAccount` takes that lock before. Choose while reading and tell me which and why, before you build.
2. **62:** a third `onlyIf`: the account is still suspended and its end has passed, by the clock of the database, judged in the closing statement itself. Banned, lifted, prolonged or closed meanwhile: `undefined`.
3. **63:** no SQL null stands for a wish. Each of the three wishes is a value of its own in the statement; a missing `profile_set` matches nothing.
4. **64:** `heldCall: "wait"` inside a transaction with a lock budget is refused always and at once, whatever is left of the budget, not by comparing times.
5. **65:** the five tests that are missing, each red with the reviewer's fault.
6. **66:** the test for the wait looks only at its own connections.

Nothing changes for the replacement: the statements on the wire stay as they are except the closing UPDATE's text; `replace.test.ts` stays unedited. CRITICAL (`auth/**`). At most about 250 lines; past 350 stop with the cut. No migration, no change in `packages/shared`.
The checks, the rules for commands and the way to finish are those of `e2-brief.md`; edits only with the write or edit tool; faults with `--fsModuleCache=false` and proof that each has loaded. Text `data/pr-t052-e2b-body.md`.
