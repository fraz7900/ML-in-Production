# T-052 S6b1a and S3 | Astra | 2026-12-28

## Revisions

`git merge-tree --write-tree 8c382763 769f9c26` gave 4e8b82dda746f9c0b658982f8858fa6b87fde0d8, identical to dc635630. Net edits on both sides meet in the README, lock-sites.ts, ended.ts, map.ts and map.test.ts. The request expiry rule, request-row lock exception and 046 index checks coexist with the call and receipt rules, erase key check and file map. Shared earlier T1 changes cancel. The interaction that failed was across files. The third clock case advanced the line by a year, S3 hid the next request, and the helper assumed acceptance had created a friendship. See join.log.

`git diff dc635630 027bbe14` adds only the line reset before pair creation. `git merge-tree --write-tree bf1585b3 027bbe14` gave c7fd146fdc52858efb29d30db17fe53e1a1668a9. This equals 67dcd35b, bf1585b3 and cf54e45b. The empty diff between the two review heads transfers head.log and probes2.log to 67dcd35b. Both final ranges passed git diff --check.

## Eight checks

1. `node ../../../../data/t052-s6b1a-a/compare.cjs` in the backend compares final Git sources with the same scripted answers, SQL, arguments, warnings, steps and pauses. See parity-verified.log. 232 four-tick scenarios, 219 identical, including off, list errors, clock waits, thrown steps past budget and stops inside steps. Three stops during the late query skipped a final list read. Ten injected pause failures rejected the new tick. The production timer resolves. Neither variation showed incorrect erasure.
2. With 501 tied obstacles ahead of one good item, limit 500, errors or idle results, both queue styles reached it. Non-draining batches that always return more also reached it. A failed list did not stop the next queue in 20 ticks. A drain queue always returning more monopolizes that queue, though other queues get turns. A frozen or decreasing injected clock with endless more reached the forced stop at 10,000 steps. A forward jump reached the deadline. Production uses performance.now() and a permanently ended chat has finite messages. Both termination and fairness assume bounded database calls, a progressing clock and finite drain work. Continuous overload has no deadline guarantee.
3. A non-null permanent end requires removed_at, a closed_at on either side, or a receipt on either side. The union includes each source. The account case uses the latter two, including a suspended person with only a receipt. Bare rows require either erased profile. The exact conditions remain in the query. A bar alone never qualifies. Checked against loop-all.test.ts and two independent omissions.
4. A successful line advance precedes the late check and the seven lists. Chats drain first within a turn. Requests, consent, calls, profiles, bare pairs and final stamps follow. A deleted consent or call batch goes to the back. try_again and retry_later warn, waits_for_room, waits, nothing_left, not_due and an already completed row leave the current list. All are re-read next tick. A thrown step warns and advances, even if COMMIT succeeded. Later queues check their own dependencies. `node data/t052-s6b1a-a/minute.mjs` at the review head modeled 5,000 deletions with two chat and call visits per item, one of each other step, a 20 ms pause and no list delay. At 5, 50 and 250 ms per step all finished in 132, 383 and 1,436 ticks, within 2,880. This models capacity under fixed load, not a guarantee. See minute.log for the additional step after a pause.
5. live.mts held a completed COMMIT reply after deleting 500 of 501 messages. A second tick shared the promise. Close stayed pending until release. The lost reply produced erase_failed. Two fresh loops with independent pools on the same schema then finished the account with zero messages, friendships, requests or calls. These were in-process loops. The call step has up to three attempts, nominally 3 × (2.5 s acquisition + 1 s transaction) = 10.5 s. Chat can take two transactions, nominally 7 s. Allow client query and rollback grace of up to 0.5 s each per attempt. A direct list can take 2.5 + 12.5 s. The line transaction has separate query timeouts, up to 2.5 + 3 × 12.5 s for BEGIN, line and COMMIT, and the clock-wait branch can still read late chats, another 15 s. No absolute wall-clock bound under a stalled event loop. I did not force every timeout or run two OS servers.
6. With 502 equal microsecond timestamps, the second page began with 501, 502, 1. A missing id did nothing, the last id erased only that row and an omitted id erased the first. The checked-in suite also covers a not-yet-due id.
7. cost.mts captured the exact first-tick SQL with no cursor, then ran EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) once per query and state after ANALYZE in a private schema. See probes2.log. 50,000 friendships, 20,000 accounts and 20,000 requests. Due state has 5,000 due requests and 5,000 ended pairs, half closed with profiles erased, half suspended with receipts. Each half exercises different downstream work. No calls seeded, so the call list measures an empty calls table. Times below are PostgreSQL execution ms excluding planning, line advancement and network.

| Query | Idle | Due |
|---|---:|---:|
| Late chat | 133.650 | 0.092 |
| Chat | 725.057 | 751.519 |
| Request | 0.090 | 3.368 |
| Consent | 5.319 | 132.736 |
| Call | 0.228 | 1.169 |
| Profile | 1.153 | 16.857 |
| Bare | 2.256 | 38.126 |
| Stamp | 1.303 | 3.644 |
| Total | 869.056 | 947.511 |

Idle chat JIT alone cost 589.898 ms. The six new lists took 10.349 ms idle. Index 046 filtered requests using an index-only scan idle and a bitmap scan with 5,000 due, then a top-N sort for 500 rows. This run gives no reason for another request index. The account union reached receipt-only accounts using the receipt table. The idle total exceeds the original 100 ms target and slightly exceeds the later approximate 0.8 s allowance. One sample only. Schema dropped.
8. In-memory Vite transforms, no source edits. Each selected loop-all.test.ts assertion failed. fault1.log through fault6.log follow this order.

| Fault | Catch |
|---|---|
| Drop non-draining requeue | pauses between two steps, six instead of seven |
| Suppress mandatory first turn | does every kind of work, no writes at zero budget |
| Warn on nothing_due instead of try_again | says erase_failed, request warning missing |
| Supply era 1 unconditionally | gives the consent step its era, consent erased |
| Duplicate side A in place of B | narrows to candidates, missing pairs |
| Ignore receipt-only accounts | narrows to candidates, missing pairs |

## Commands

The locked commands below run from projects/yaarian/services/backend. Run cost.mts only once per measurement with DEPLOY_ENV=test. The successful wrapper probes.mts checks the failed startup logs from this worktree. The earlier standalone attempts lacked DEPLOY_ENV and stopped before connecting. The first wrapper was stopped after pagination because my test double made query read-only and pool shutdown hung. probes2.log is the completed run with the corrected wrapper. parity-verified.log uses an assertion that allows the unchanged erase_late warning immediately before the skipped list read.

```sh
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ba_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --exclude 'data/**' src/safety/erase src/friend* src/lock-sites*.test.ts src/app*.test.ts src/auth/account-lines.test.ts src/t1-ended-pair.test.ts src/consent-legacy-rise-stamps.test.ts
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ba_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --exclude 'data/**' src/safety/erase src/friend* src/lock-sites*
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ba_test node --import tsx ../../../../data/t052-s6b1a-a/probes.mts
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ba_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --exclude 'data/**' --config ../../../../data/t052-s6b1a-a/mutant1.mjs src/safety/erase/loop-all.test.ts -t 'pauses between'
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ba_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --exclude 'data/**' --config ../../../../data/t052-s6b1a-a/mutant2.mjs src/safety/erase/loop-all.test.ts -t 'does every kind'
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ba_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --exclude 'data/**' --config ../../../../data/t052-s6b1a-a/mutant3.mjs src/safety/erase/loop-all.test.ts -t 'says erase_failed'
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ba_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --exclude 'data/**' --config ../../../../data/t052-s6b1a-a/mutant4.mjs src/safety/erase/loop-all.test.ts -t 'gives the consent'
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ba_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --exclude 'data/**' --config ../../../../data/t052-s6b1a-a/mutant5.mjs src/safety/erase/loop-all.test.ts -t 'narrows to'
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ba_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --exclude 'data/**' --config ../../../../data/t052-s6b1a-a/mutant6.mjs src/safety/erase/loop-all.test.ts -t 'narrows to'
```

The first scope ran on dc635630 (938 passed, one failure) and bf1585b3 (950 passed). From projects/yaarian, npm run typecheck passed. npm run lint failed only in the pre-existing backend/data/t052-sp-o scripts. npm run lint -- --ignore-pattern 'services/backend/data/**' passed. Full suite and deployment checks are outside this review.

The second scope passed at 027bbe14, 837 tests in 49 files (join-fixed.log). The worktree is detached at 67dcd35b. The locked cleanup command below dropped both assigned databases by full name and verified their absence (cleanup.log). The interrupted first probe's schema was in the same disposable database.

```sh
flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6ba_test node ../../../../data/t052-s6b1a-a/cleanup.cjs
```
