# Server points after the second reviewer's group A1 (F-T-051-226 to 228, 237; F-T-052-211, 221, 226, 227)

Astra passed all five slices about invitation codes and the closing function; these MINOR points are left (`data/reviews/t051-h10-astra-r1.json`, `t052-e2-astra-r1.json`, `t052-e2b-`, `t052-e2c-astra-r1.json` in the main checkout, each with its repair).

**Branch:** `agent/T-051-a1-points` from the head of `agent/T-051-h10-0c-contract` (in my message; it is the joined version `f6128ce2` plus two corrected sentences of the contract). Red test first for each.
1. **226:** a claim that was refused (expired after a wait) never commits its DELETE, whatever the attempt finds afterwards: begin again when the phone has got an account meanwhile.
2. **228:** the time that a new code is good for counts from the moment it is made, by one reading of the clock; also inside a long transaction.
3. **227 (T-051):** the scan sees the table's name behind an escaped line break.
4. **T-052-211:** an error from `between` can never commit half a closing, also one that is marked "commit"; the function itself holds that, not a comment.
5. **T-052-221:** the table test for the end of a suspension runs a suspended account under `suspension-over`.
6. **T-052-226:** a proof that has ended cannot be made good again: bound to the very marker of its transaction, and `whileRunning` is only for the two owners of transactions.
7. **T-052-227:** a full pool answers 503 like any other "too busy", not 500: look whether it is one place for all routes.
8. **T-051-237, the server's half:** `GET /v1/catalog` is never cached on the way (`no-store`) and names the version header in `Vary`; the same thought for every other answer that depends on `Client-Version`.
About 200 lines with tests; count before the last ones; past 300 stop with the cut. CRITICAL (`auth/**`). No change in `packages/shared`, no migration. Own test database: `YAARIAN_TEST_DATABASE=yaarian_a1fix_test`. Checks: your tests, `auth/**`, budget, db, the lock scans, typecheck, lint, `check.sh`; the full backend suite once at the end, when no other full suite runs. The rules for commands and the way to finish as in `T-053/k2c-brief.md`: files only with your write or edit tool, no variable in a redirect. Text `data/pr-t051-a1-body.md`.
