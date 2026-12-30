# Astra review of T-053 report-times

Detached 6c73e6f2347151aa5df7fee68c7fa6433d7c21e9 against 8e827bb4c9256972dcf532fe0de775dd1fecb7b6. PASS. No findings.

## Runs

Run the saved scripts from the worktree root with bash. staff.sh ran the unchanged head suite once, 578/578 in 46 files (staff.log). probes.sh ran the new read.test.ts against the exact base helper (base.ts from git show), then the full read test file against head. probe.mjs substituted the helper in memory on base only and placed probes.ts in the 782 test's suite to reuse its real menu driver. The transformed line numbers in red.log refer to the in-memory test. No tracked source changed. drop.sh removed only yaarian_t053rta_test and confirmed it absent (drop.log).

| Check | Base | Head |
| --- | --- | --- |
| Frozen clock, eight reports, original new assertion | Failed | Passed |
| Second ID sorts first, time advances 1 ms across New York fall-back | First marker | First marker |
| Same clock, second ID sorts first | Second marker, failed 782 | First marker |
| Second clock reading 5 s earlier | Second marker, failed 782 | First marker |
| Explicit identical times, second ID sorts first | Second marker as expected | Second marker as expected |
| Burst with rollback, explicit override and catch-up | Omitted | Passed |

red.log has exactly the three expected failures and two passes. green.log has 11 selected passes. Skips came from name filters. The 782 probes read stored milliseconds, listReports and livePairOf under Asia/Kathmandu, America/New_York and UTC, then checked both “Not read.” pages in the menu. The actual GitHub timestamps are unknown. A tie is sufficient and a backwards step also works on base. No reversal with increasing times was observed.

## Review

- Staff read.ts:162–165 puts urgent reports first, then orders by created_at and id. Both 782 rows have equal urgency. report.ts:100,169 orders the pair by created_at and id. menu.ts:352 opens the selected ID. The timestamp is timestamptz and the ID is a text primary key (migrations/001_core.sql:88–97). This gives a stable order for fixed rows even on a real tie. Insertion order on a tie is not promised. A later urgent report can legitimately lead a list.
- test-read-fixtures.ts:34–36 advances a per-fixture millisecond counter synchronously before awaiting SQL. Every default advances by at least 1 ms or catches up to one hour before the current reading. Explicit fields win and consume a counter step without setting the baseline to the supplied date. The burst's 128th default was 128 ms ahead of the original baseline with one explicit override. No current caller requires an exact hour or compares defaults at such a boundary. A prolonged frozen clock or a very large rollback can pull the baseline away from an hour ago. Current tests are small and the counter dies with the fixture.
- The clock spy is restored in finally. Each fixture owns an isolated schema (test-db.ts), and beforeEach truncates accounts CASCADE, including reports. The unrestricted query sees only the eight writes. The following list test checks exact counts. The diff only adds the import and test in 54336e023 and changes the fixture in 6c73e6f23. No existing assertion changed. The new test has the brief's acknowledged 1/40320 chance of passing a fully tied mutant. Direct interval assertions in probes.ts cover that gap.

## Other order assumptions, outside the slice

Static candidates under services/backend/src, no observed failure claimed. API requests take time, so ties are less likely than with direct fixture inserts. db.ts:388–390 returns a JS Date and the API stores whole milliseconds.

- staff/k3m-rule.test.ts:134–141,153–154 assumes the first inserted report was opened. Covered by this fix.
- staff/truth.test.ts:55 takes the newest row by created_at DESC, id LIMIT 1, which can misidentify the last POST at 144–149 or 187–191.
- bio-opener.test.ts:129,135–139 expects the two profile snapshots in insertion order after separate POSTs and intervening profile writes.
- safety/erase/f7-story.test.ts:93–94,125–126,132,224,308 expects sent_at, id to preserve message send order in REST and SQL.
- attendance.test.ts:72,91–92,123–129 also assumes join order. This is a weaker analogue since rooms/attendance.ts:38–39 writes clock_timestamp() directly with finer precision and the query has no ID tiebreaker.

