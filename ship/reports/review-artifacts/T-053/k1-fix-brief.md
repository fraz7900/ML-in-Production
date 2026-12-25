# T-053 K1 fix pass 1 (F-T-053-206 to 215)

Result: `data/reviews/t053-k1-opus-r1.json` in the main checkout (each finding with its proposed repair); probes and faults in `ship/reports/review-artifacts/T-053/k1-opus-r1/`. Same branch, `agent/T-053-k1-results-and-log`, on top of `987ee4a7`. Migration 037 is on no server yet, so it is changed itself. First commit: the reproductions as red tests.

1. **206 (MAJOR, D-498):** a line for an act on an account (`suspend`, `ban`, `lift`, `close_account`) has the account's id and NO report id; a line for a report has the report's id and no account id. The database refuses both together, and the type `StaffLogEntry` cannot say it. The test that expected both is turned round, in a commit that says why. `refused`: at most one of the two, as now.
2. **207:** the database itself gives every line its number and its time, whatever the statement says (a trigger before the insert, COPY included). A number taken in advance does no harm.
3. **209:** the closing time is never before the opening time, also when the clock was set back; it goes through instead of failing.
4. **210:** the functions of the store never let an error of the database out with its text: a fixed error of our own, without values, ids or the row. A test looks through message, detail and everything else that can be printed.
5. **211:** ids have exactly the form that `newOpaqueId` makes; a reason stands only on `suspend` and `ban`.
6. **212:** each function works only inside a transaction of the caller, and says so before it does anything (a savepoint as the first statement fails outside one).
7. **213:** a test for each of the eleven faults that were not seen; each word of `outcome`, `action` and `reason` is tried against the database, taken from one list in the code.
8. **214:** the scan sees `LOCK TABLE` with several tables, and in the store `TRUNCATE`, `ALTER TABLE`, an `UPDATE reports` without `WHERE id`, and `preserveReport`.
9. **208, 215, words only:** the text and the README say: the server's own connection owns the tables, so whoever holds it can take the triggers away; a gap in the numbers is normal (a decision that was rolled back); what `outcome`, `note` and `staff_log` are and how long each stays.

About 220 lines; past 320 stop with the cut. Checks: your tests, safety, retention, migrations, the lock scans, typecheck, lint, `check.sh`; the full backend suite once at the end, when no other full suite runs. The rules for commands and the way to finish are those of `k1-brief.md`; faults with proof that each has loaded. Update `data/pr-t053-k1-body.md`.
