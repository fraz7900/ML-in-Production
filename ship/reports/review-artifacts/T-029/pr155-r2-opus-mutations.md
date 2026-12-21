# PR #155 round 2 (Opus second reviewer): reproductions and mutation runs

Head efc8032. Base for the repro run: a62fb04 (merge-main chore, = round-1 code). All runs: one test file at a time, compose stack
up, from a scratch copy `data/a62/projects/yaarian/services/backend` (git archive) with node_modules symlinked to the worktree.

## Round-1 repros (pr155-astra.test.ts from 7348c00)
- At a62fb04: 3/3 fail on the original assertions:
  - 1541 `expected [ true, false ] to deeply equal [ false, true ]`
  - 1542 `expected true to be false`
  - 1543 `expected 5000 to be less than 5000`
- At head: 3/3 pass. The only later edit to the file (4cd4426) removes an unused `mutualPushes` helper; no assertion changed.

## Mutations at head (each restored afterwards, diff checked)
1. NoticeQueue finally: `if (this.dirty.delete(id) && !this.closed) this.pending.add(id);` -> `this.dirty.delete(id);`
   notice-queue.test.ts: "re-runs a pair enqueued while its job is in flight exactly once" FAILS. (1545/1562 bite.)
2. mutualAndLive without `row.warmed_up_at !== null`:
   notice-warmup.test.ts 6/7 FAIL (announced 1/1 vs 0/0; mutual order [true,false]; sweep returns the pair);
   pr155-astra 1541 FAILS. (1541 gate bites.)
3. warmUp without `deliver.required(async () => { notice?.enqueue(id); })`:
   notice-warmup.test.ts: the v2 GET, v1 GET and chat save paths time out with no rise (the later 503s are fallout from the held
   admission slots). (D-210 item 2 bites.)
4. runNoticeJob takes `SELECT 1 FROM consent_owners WHERE friendship_id = $1 ORDER BY account_id FOR UPDATE` (+50 ms) before the
   notice row (inverts the legacy order notice row -> owner row):
   consent-notice.test.ts "P-deadlock guard" FAILS with statuses [200,200,200,200,500,503]. (1544/1561: the guard can now fail.)

## Head runs (single files)
- pr155-astra 3/3, notice-queue 4/4, notice-warmup 7/7, consent-notice 8/8 (alone; 4 reds seen only when run in parallel with
  the other notice files against the shared DB, gone when rerun alone), typecheck 0, eslint on the delta files 0.
- `git diff a62fb04 HEAD -- projects/yaarian/packages services/backend/src/lock-sites*.ts` is empty; runNoticeJob's locks
  (R via lockNoticeKey, notice row NKU, plain reads) are unchanged in the delta.

## F-T-029-1591 (MINOR) reproduction
`grep -rn "counters()" services/backend/src --include=*.ts | grep -v .test.ts` returns only the definition in
consent/notice.ts. The doc comment says "tests and the failure alert read these", but no alert or log reads `failures` or `dropped`,
and `enqueue` drops a pair at NOTICE_PENDING_CAP with no log line (only the counter). Proposed test: fill the pending set past
the cap with a logger spy and assert one fixed-code warning (for example `notice_dropped`) per drop or per sweep interval.
