## T-041 S6f: old practice requests are deleted after 24 hours

### What this brings for users
A stored practice request says who asked whom, and when. One that led to no call is now deleted 24 hours after it ended (D-470). Practice calls are still switched off. A complaint about pestering can no longer be checked from the request after a day; a report that somebody sends is kept as before.

### What changes
- `TALK_REQUEST_RETENTION_HOURS`: default 24; a server set below 24 or above 48 does not start.
- The maintenance pass deletes ended requests as its own last step (`talk/retention.ts`): never a pending one, an accepted one, or one that a call refers to. A held row is left for the next pass. A failure is logged as `talk_delete_failed` and stops nothing else; a failure earlier in the pass does not stop the deletion.
- "Not now" and cancel answer 404, not 500, when the request was deleted between their two reads.
- Backend README: two sentences.
- No migration, no index, no change in `packages/shared`.

### How much it keeps up with
Portions of 100, at most ten in one pass, so at most 1000 rows a pass. A pass starts at most once a second. With one-second passes that is up to 86 million requests a day; if the other steps make a pass take 10 s, up to 8.6 million. While fewer than 1000 fall due between two passes, a row goes at the first pass after its 24 hours: normally within a few seconds. After a stop of the server or of the deletion, the backlog goes at up to 1000 a pass (100,000 rows: about 100 passes).

### Index
Measured on the real migrations, one portion of 100, without an index on `closed_at`: with 100,000 old rows median 5 ms (worst 15 ms); with 100,000 rows kept and none due median 12 ms (worst 20 ms), once a second. An index would bring the second to 0.5 ms. Not added.

### Tests
`talk/retention.test.ts`, 10 cases: 24 h goes and 10 s less stays, every ending, held ones; pending and accepted stay; daily limits and the repeat of a create unchanged; config bounds; ten portions a pass; a locked row, creates and repeated cancels beside the pass; the forced order for the 404; a failure in either direction; a row a call refers to (with the foreign key and guard removed in the test schema, since they allow no other state). Each of 14 deliberate faults turned at least one of them red.

### Results
Full backend suite (run alone): 176 files passed, 1 skipped; 2394 tests passed, 10 skipped. Typecheck and lint clean; `scripts/check.sh` passed (83 passed, 1 skipped); `npm run test:e2e` passed.

### Limits
- If deleting fails or no server with maintenance runs, rows stay longer than 24 hours.
- The foreign key already refuses the deletion of a request that a call refers to; the extra condition keeps one such row from refusing its whole portion.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
