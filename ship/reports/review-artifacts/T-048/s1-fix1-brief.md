# T-048 S1+S2, pass 1 after the fresh Opus review (PASS at 7b5bd018, five MINOR)

You know this change; no read-back. Branch `agent/T-048-s1-year-and-hash`, start from `7b5bd018`, new commits only. In the main checkout: `data/reviews/t048-s1-opus-r1.json` (F-T-048-31 to 35); scripts and `results.txt` in `ship/reports/review-artifacts/T-048/s1-opus-r1/`.
029 is on no other branch and in no database that anybody needs, so the file itself is changed.

1. **31 (the important one):** your risk was real: with the old server running, the rewrite of the column gave 12 false 401s in 2,100 replies, and on a 401 the app gives up the account. The rewrite was my "yes"; it goes out again. In its place, as the reviewer tried: `UPDATE accounts SET install_id = NULL WHERE install_id IS NOT NULL;` and `ANALYZE accounts;`. A test with the old server's own statements running beside the migration: no 401. Your test of rows and `pg_stats` stays. README: run `VACUUM accounts` once afterwards (old row versions). "Stop the old server first" stays in the README as good practice, no longer as the only protection.
2. **32:** `CHECK (install_id IS NULL)` on `accounts`; the old server's INSERT still passes through the trigger, an UPDATE or an INSERT without triggers is refused. Tests for all three.
3. **33:** the README line about database logs also names a rollback: with statement logging on, the old server writes plain ids again.
4. **34:** README and text say what gets worse with a year: a copied key works for up to a year unused; a phone given away without a reset opens the account, and each start renews it.
5. **35:** tests that fail when the hash index is no longer partial and when `accounts_by_line` is missing.

Typecheck, lint, the auth, migration and scan files, `backend.test.ts`, `bash scripts/check.sh`; at most 2 workers; no second full run. Push once; text up to date. Commands as in D-331. A blocked git command: report the code and wait. No `git fetch`, no install, no `shipctl report`. Finish with a short message: head, results, open points.
