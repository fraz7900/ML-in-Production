# T-052 F6c: `dueForChatEraseSql`, microsecond-exact `erase_line`, shared monotonic `transactionTimeoutMs` (incl. per-statement `SET LOCAL`), and per-minute candidate list

## Not verified (first)
- **Full backend test suite:** not run (held for orchestrator turn).
- **Separate faults for each of the 4 individual `dueForChatEraseSql` call sites and `COMMIT` without a limit:** `dueForChatEraseSql` is one helper used at all 4 sites (tested by dropping the guard inside the helper); `COMMIT` limit verified by `f6c.test.ts` (578) with injected 620 ms + 620 ms delay.
- **Real OS/host clock change and Docker image build:** not run.
- **`transact` without `transactionTimeoutMs`:** verified unchanged by code path (`deadline === undefined` adds zero extra statements) and `src/safety/erase/` tests + `typecheck`/`lint`.

## Commits on `agent/T-052-f6c-line-step-queue` (from `96b7f71b`)
- `290cad01` — red tests for 598, 546, 578, 602/590/591/608 (`f6c.test.ts`)
- `0ab63a19` — **598**: `dueForChatEraseSql` in `ended.ts` (`ended < line AND ended <= statement_timestamp() - interval '48 hours'`)
- `47da6999` — **546**: single-SQL microsecond-exact `erase_line` update in `line.ts`
- `d10cacdd` — **578**: opt-in monotonic `transactionTimeoutMs` in `db.ts`
- `1d64928d` — **602/590/591/608**: one list per minute (`CANDIDATE_LIMIT = 500`), pre-`LIMIT` failed ranking via `UNNEST ... WITH ORDINALITY`, bounded `failedOrder` map (`MAX_FAILED_TRACKED = 5_000`)
- `6882211e` — **A & B**: move late-deadline check outside `try/catch` (single release), per-statement `SET LOCAL statement_timeout = remaining`, bounded `ROLLBACK` grace window (`f6c-ab.test.ts`)
- `0c65d64a` — **C & D**: restore `barred_at` 50 h backdate in `chat-step.test.ts` (line past all three); add `candidateLimit` / `maxFailedTracked` options to `createEraseLoop` + `f6c-d.test.ts`

## Benchmark (`data/bench-f6c.mts`, 3,000 due chats, 1 msg each, after `ANALYZE`)

| Case | `list_ms` | `EXPLAIN` total | `hasLateChat_ms` | `erased_in_10s` | Reads | `read_p95_ms` |
|---|---:|---:|---:|---:|---:|---:|
| Before F6c (Astra 608) | — | — | — | 70 | — | — |
| 20,000 friendships | 823.9 ms | 475.6 ms | 1.3 ms | **325** | 47,228 | 0.31 ms |
| 100,000 friendships | **616.5 ms** | 592.8 ms | 1.0 ms | **301** | 42,175 | 0.45 ms |

`EXPLAIN (ANALYZE, BUFFERS)` top lines at 100,000 friendships:
```
Limit  (cost=3506746.53..3506747.78 rows=500 width=46) (actual time=592.735..592.772 rows=500 loops=1)
  Buffers: shared hit=638133
  InitPlan 9 (returns $8)
    ->  Index Scan using erase_line_pkey on erase_line  (cost=0.15..8.17 rows=1 width=8) (actual time=0.010..0.010 rows=1 loops=1)
          Index Cond: (id = 1)
          Buffers: shared hit=2
  ->  Sort  (cost=3506738.36..3506766.14 rows=11111 width=46) (actual time=255.965..255.981 rows=500 loops=1)
        Sort Key: (COALESCE(fail.ord, '0'::bigint)), (LEAST(f.removed_at, (SubPlan 1), (SubPlan 2), (SubPlan 3), (SubPlan 4))), f.id
```

## Planted faults (one by one, `--no-fsModuleCache`, reverted after each)

| Fault | File & line | Test(s) that went red | Failure message |
|---|---|---|---|
| `A`: late check inside `try/catch` (original bug) | `src/db.ts` | `f6c-ab.test.ts` (A) | `AssertionError: expected [ Error: Query read timeout, ...(1) ] to have a length of 1 but got 2` |
| `B / D1`: drop per-statement `SET LOCAL statement_timeout` | `src/db.ts:114` | `f6c-ab.test.ts` (B) | `AssertionError: expected 1553.6694969999999 to be less than 1350` |
| `598`: drop `statement_timestamp() - 48 hours` guard | `src/safety/erase/ended.ts:36` | `f6c.test.ts` (598) | `AssertionError: expected 'deleted_batch' to be 'not_due'` |
| `546`: `date_trunc('milliseconds', ...)` (JS `Date` loss) | `src/safety/erase/line.ts:48` | `f6c.test.ts` (546) | `AssertionError: expected '2026-05-31 12:00:00.123+00' to contain '12:00:00.123987'` |
| `578`: ignore `transactionTimeoutMs` | `src/db.ts:91` | `f6c.test.ts` (578) | `AssertionError: promise resolved "undefined" instead of rejecting` |
| `D2`: drop `COALESCE(fail.ord, 0) ASC` | `src/safety/erase/loop.ts:89` | `f6c-d.test.ts` (rank) | `AssertionError: expected null to be an instance of Date` |
| `D3`: remove `maxFailedTracked` eviction | `src/safety/erase/loop.ts:55` | `f6c-d.test.ts` (bound) | `AssertionError: expected 3 to be less than or equal to 2` |
| `598 delete`: `chat-step.ts` delete batch back to `ended < line` | `src/safety/erase/chat-step.ts:36` | `f6c.test.ts` (598) | `AssertionError: expected 'deleted_batch' to be 'not_due'` |
| `598 final UPDATE`: `chat-step.ts` final `UPDATE` back to `ended < line` | `src/safety/erase/chat-step.ts:80` | `f6c.test.ts` (598 no-msg `opener_*`) | `AssertionError: expected 'erased' to be 'not_due'` |
| `598 list` (`loop.ts`) & `598 count` (`chat-step.ts`) | `loop.ts:83`, `chat-step.ts:57,94` | Guarded (no separate test) | Cannot cause early erasure: delete & final `UPDATE` independently guard |
| `578 COMMIT`: `COMMIT` given `cap + CLIENT_EXPIRY_MARGIN_MS` instead of `rem` | `src/db.ts:129` | `f6c-ab.test.ts` (578 COMMIT) | `AssertionError: expected [ 1500 ] to deeply equal [ 400 ]` |
