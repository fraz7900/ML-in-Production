# T-041 S4c, pass 2: four small points before Astra

You know this slice; no read-back. Branch `agent/T-041-s4c-attendance`, start from `554886fd`, new commits only. The second fresh Opus passed it (941 to 944 MINOR, each with a tried repair). In the main checkout: `data/reviews/s4c-opus-r2.json`; files in `ship/reports/review-artifacts/T-041/s4c-opus-r2/`. Astra has not reviewed the slice yet, so these go in first.

1. **941:** with less than 1,000 ms of the join's own time left, the record is skipped: the person comes first, one `attendance_unwritten`, no row. Named constant with the reason. Tests: a locked table with 900 ms left (join kept), with plenty left (as today), a free table with little time left.
2. **943:** the closing pass gets the same short limits as the leave, so that a locked attendance table never delays the end of a friend's ring. Test with the locked table.
3. **944:** a test that fails without the 250 ms lock limit.
4. **942:** nothing to build: one sentence in the text (70 leaves at once together with a locked table can cost a friend's join; accepted for M1).

Typecheck, lint, the attendance, rooms-kind, join, sweep, webhook and scan files, the comparison of friend calls, `bash scripts/check.sh`; at most 2 workers. Push once; text up to date. Commands as in D-331. A blocked git command: report the code and wait. No `git fetch`, no install, no `shipctl report`. Finish with a short message: head, results.
