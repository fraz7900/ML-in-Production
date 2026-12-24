## T-041 S6b1: "not now", cancel, and requests that run out

Stacked on S6a1c (`2b8dc956`), with S6a2 (`5234068e`) and S5h (`80054b21`) merged in. The one conflict was in `logging.ts`, where both sides had added log words; both are kept.

### For users
Nothing yet: practice calls stay switched off. Once they are on, the person asked can say "not now", the asker can cancel, and a request that has run out or can no longer lead to a call closes by itself. The asker reads "not now" and no answer alike.

### What changes
- **`POST /v1/talk-requests/:id/actions`**: `decline` (the person asked) and `cancel` (the asker). The same person's repeat answers 200 again. A stranger, an unknown id, the wrong one of the two and the person asked by a held request get the same 404. A request that ended in another way, or whose time is over, gives 409 `conflict`; in the second case the end is stored. The time and the sign-in are read after the request's row is locked. 30 actions a minute.
- **`accept` is a 400 `invalid_request` until S6c1**, like any other word that is no action: it is refused before anything about a request is read, so it says nothing about one.
- **The sweep** (`talk/end.ts`), each second, after the ring sweep and also when that one failed: one statement, at most 100 rows, waits for no row. It stores `expired` or `withdrawn_call`. For a held request only a call accepted after it was made counts on the side of the person asked.
- **Log words:** `ring_sweep_failed` and `talk_sweep_failed`, at most once a minute each. They replace the `ring_sweep` line, which was written as `internal`.
- **Events:** `talk.request.updated` to both, never to the person asked by a held request. No push.

### Also in this slice
- **Open points of S6a2:** the list of requests has the usual bound of 200 and keeps the running one and then the newest (F-T-041-2004); tests for the reads of a stranger, for reads that take no lock and write nothing, for the length of a held request, for a badly formed id and for the switch of the other kind (2001 to 2003, 2005, 2006).
- **Open points of S5h:** a block whose COMMIT fails, or whose answer is lost, is not answered with 204 (1961); two sentences in the README (1962, 1963).
- **Open points of S6a1c:** the three places are one number for the server, and the 2 seconds start before the wait for a place (1981); the 500 ms bound of one test is gone (1982); the lock scan sees a key kept in an SQL constant (1985); events are compared by the test's own people (1987).

### Tests
New file `talk/end.test.ts`, orders forced with locks and seen in `pg_locks`:
- the person asked learns nothing of a held request after any of its ends, also when they ask the asker;
- "not now" and no answer read alike for the asker, except for the time;
- the sweep's cases, in one pass; 100 at most; a locked row is left for the next pass;
- an action beside another action and beside the sweep; a create that waited for the row an end was writing goes on, and counts what changed meanwhile;
- no push; each sweep fails alone, and the log names which one.

### Results
- `npm run typecheck`, `npm run lint`, `bash scripts/check.sh`, `npm run test:e2e`: pass.
- Full backend suite on `529ad3fd` (577 s): 173 files passed, 1 failed, 1 skipped; 2333 tests passed, 1 failed, 10 skipped. The failure was the ring sweep test, which still expected the old log line twice. It reads `ring_sweep_failed` now (`b4c1f5dc`, that test file only); the file alone passes (6 tests), and so do the lock scans and talk tests (616). 
- Full backend suite again on `b4c1f5dc` (868 s, other test runs on the same computer): 169 files passed, 5 failed, 1 skipped; 2324 tests passed, 7 failed, 13 skipped. The failures, in `join-db-expiry`, `attendance`, `join-removal`, `lost-connection` and `pool-isolation`, are timeouts and things not ready or done in time. These five files then passed alone on the same head (69 tests). **No full run of this head has been clean.**
- Deliberate faults, each turns a test red: 13 for the S6a2 and S5h points, 27 for this slice, 3 for the S6a1c points.

### Limits
- No block and no closing ends a request yet (S6b2). Until then such a request runs out.
- The sweep of this slice sends no event for an account that has just closed; that comes with the closing (S6b2).
- Several tests stop a create or an end and release it within the create's 2 seconds; on a very slow machine they could fail by time.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
