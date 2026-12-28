feat(yaarian): a report keeps four facts of its call (T-052 S2a)

## Summary

So that a call can be erased later, a report about a call keeps its own copy of the call's kind, time, answered flag and caller (migration `043`).

- `POST /v1/reports` copies them from the read that proves the call is this pair's. Its reply and refusals do not change.
- Staff are shown the call itself while its row is there, and the copy after it is gone. All four come from one of the two, in the one statement that reads the report.
- When a call is deleted, a trigger writes the four facts into the reports that name it. So a call reported while it rang is kept as accepted, and a report without a copy (from before `043`, or written by an older server) gets one then. There is no one-time fill.
- A report that names a call of other people is left as it is, so it cannot block a deletion. Every version of the route has refused such a report (404).

## Review findings

- F-T-052-1170 (friend call reported while ringing shown as not answered): fixed by the live read and the trigger.
- F-T-052-1171 (report of an older server has no copy): fixed the same way.
- F-T-052-1172 (tests): the route tests now have a practice call, calls reported by the caller, an unanswered call, a preserved and a closed report.

## Locks

No path holds a report's row and then locks or writes a call's row: opening, closing and reopening a report, preserving it and the clean-up of old reports touch `reports` and the staff log only. The staff screen reads the call without a row lock. So the trigger's write can wait for such a transaction. The other way round is possible in one case only (F-T-052-1240): a transaction that deletes several calls holds the reports of the first ones, and the clean-up of old reports deletes several reports in one statement, so the two can close a circle (`40P01`; nothing is lost, one of them is tried again). Nothing in `src/` deletes a call today; the step that will (S5) deletes with a short lock limit and tries again after `55P03` and `40P01`, or one call per transaction.

Migration order: `reports` first, then `calls`. Account replacement reads `reports` (`auth/replace.ts`) and then ends a call (`auth/close-account.ts`) in one transaction. `POST /v1/reports` reads `calls` before it writes `reports`, and a read does not conflict with the trigger's lock.

## Migration on a filled table

200,000 calls with one report each:

| Statement | Lock | Reads | ms |
|---|---|---|---|
| `ALTER TABLE reports` | `ACCESS EXCLUSIVE` on `reports` | reports once (check) | 34 |
| `CREATE INDEX` | `SHARE` on `reports` | reports once | 234 |
| `CREATE FUNCTION` | none on tables | nothing | 1 |
| `CREATE TRIGGER` | `SHARE ROW EXCLUSIVE` on `calls` | nothing | 2 |

No table is rewritten. The whole migration step took 0.3 to 0.5 s. It is one transaction: reads and writes of `reports` wait from the `ALTER TABLE` until the commit, and writes to `calls` from the trigger's statement until the commit.

## Limits

- `TRUNCATE calls` does not fire the trigger. Only tests do that.
- A report still under way keeps what it read. If its call were accepted and also deleted before it commits, its copy would say not answered.

## Tests and faults

`safety/erase/report-call-facts.test.ts`, through the real routes. Planted one at a time, in memory; 26 tests in four files:

| Fault | Red |
|---|---|
| screen reads only the copy | 2 |
| screen reads only the call | 6 |
| answered from the copy, time from the call | 1 |
| trigger left out | 2 |
| trigger without the time of the accept | 4 |
| caller swapped on the screen | 8 |
| caller swapped in the copy at the report | 2 |
| kind fixed in the copy | 1 |
| check allows `friend` only | 1 |
| copy at the report left out | 4, one of them the report under way while its call is deleted |
| trigger without the caller condition | 1 |

Changed older tests, approved: the test of the one-time fill is replaced by the test of reports without a copy (its three refusals of the check stay). The fixtures of the first version of this slice are unchanged here.

## Checks

At head `878adc53`: typecheck and lint pass. Three runs, 111 files and 1,556 tests passed:

- `src/safety/`: 20 files, 128 tests.
- `src/staff/`: 44 files, 528 tests.
- report, call, migration, lock-site, talk-retention and occupancy tests: 47 files, 900 tests; 72 lock sites, 0 violations.

The full backend suite was not run here.

No package added or changed.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
