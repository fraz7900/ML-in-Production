# T-052 E6 S5 correctness and reliability review

Head `938cfa68522051c42415e83771f3d740f80777a6`, base `cf570e02fc68e355734e899a37ab659db66f7bc6`. Nine files, +355/−16. No migration, no production caller, no change to the mode switch. All references below are to this head. See result.json for the verdict and scope exclusions. File references below use services/backend/src as the root.

## 1. Due and scope

The pair key uses LEAST/GREATEST of the two lock sequence numbers, the same P that lockPairKeys takes. It serializes membership changes and call mutations using P. It allows a closure under A, new account erasure requests, changes to the line, and clock changes. The first two add permanent ends. They cannot make an already eligible friendship open again. Blocking writes removed_at only if NULL. The line writer uses GREATEST, so a backward line is a test intervention. A suspension alone never enters endedForGoodAtSql.

call-step.ts lines 18, 38–42 and 50–52 use the shared predicate on the initial check and both deletes. Every statement uses its own snapshot and statement_timestamp(). The strict comparison with the line differs from the inclusive 48-hour DB age test. A later change after the final statement snapshot is outside its decision. The participant delete uses the locked IDs. Neither delete repeats kind or friendship, which cannot change under the selected rows' FOR UPDATE. A partial final count rolls back the entire transaction. Missing line, exact equality, 1 μs clearance, open membership and valid practice/open rows with their talk requests passed in race.log. The clock safety stop for an entire job belongs to the line/loop layer. This unwired step alone can erase a genuinely old pair with a future line.

## 2. Room work

The call mutation paths take the call row before creating cleanup or provisioning. The account closure, block, expiry sweep and must-end paths also end a live call and record cleanup in one transaction. The cleanup worker locks the call then cleanup and keeps the record through reconciliation. A pending sender retains the provisioning row. Marking an uncertain send changes its state and leaves the fence in place. A cleanup seen late by the final DELETE prevents a partial commit. Foreign keys prevent creating a child after a conflicting parent deletion.

The inbox has no FK to calls. Intake, sweep, replacement checks and removal retries can commit after selection or after the final snapshot. At the first boundary the final DELETE sees pending work and rolls back. At the second, join-check.ts lines 263–278 reclassify a missing row under the pair key using the durable call_refs record. A room_started closes by name. A participant_joined stores the close as well as removing the participant. A removal with an uncertain result stays pending. The inventory sweep includes call_refs. Occupancy reads accepted calls, then checks a live row and its SID again before ending it. race.log exercises both inbox event types on real connections at each boundary, inventory, and an occupancy read surviving erasure. LiveKit was stubbed.

## 3. Recovery and status

Only ended, expired, declined and cancelled qualify. An accepted or ringing survivor, any cleanup, any provisioning including released, or any pending room event including removal keeps work visible. A mixed batch first returns deleted_batch. waits_for_room covers any remaining ineligible call, including a live one, and a failed recheck can leave other eligible rows for a later pass. It is a snapshot, not a count or a guarantee that every remaining row is blocked. nothing_left includes a missing friendship. not_due covers a present pair failing the predicate. retry_later is exhausted lock retries.

An uncertain send can legitimately wait indefinitely without matching evidence or operator release. Release alone leaves the row. The normal terminal path pairs provisioning with cleanup and cleanRoom consumes released provisioning on a successful probe, then requires successful close. An orphaned terminal provisioning row without cleanup would stay, but I found no production transition making that state. The isolated released row in the checked-in test is synthetic. Pending inbox work never expires by age. A continually failing webhook retry may hold a call indefinitely, as required by D-001. A crash before commit rolls back, after commit the next invocation selects remaining rows.

## 4. Late operations

The ended and expired callbacks deliver from captured data. The missed push checks account status and uses the friendship ID. Their deferred callbacks ran after erasure against a delivery stub in waits.log. No row was recreated. deliverRing and accepted-call reconciliation were also run after deletion. GET and action use the known predicate. The token precheck stops at the combined read. The report route takes P shared and reads evidence before insertion. An in-flight accepted report held P across a line advance and retained answered=true after S5. A later report returned 404.

## 5. Waits and retries

Pair exclusive, up to 50 call rows, participants, calls with report updates by the 043 trigger. Reports reference call_refs. An expired-report purge can take report locks in the opposite order. cycle.log saw two mutually blocked connections, then two attempts 263 ms apart with the actual purge and eraser both succeeding. In waits.log the purge correctly removed nine rows, including seven left by the earlier fixture. Its assertion expected only two, so the isolated test is the valid count. The reverse-order checks covered a block, account closure, new report and a call ending. The route on an already ended call can return before waiting.

The 250 ms lock limit applies per wait and the one-second transaction budget per attempt after checkout. Two attempts, pool wait, client grace, rollback and commit are not a single one-second wall bound. Seven independent report holders released in sequence caused SQLSTATE 57014, no partial deletion and a successful subsequent step. 57014 rejects instead of returning a result word. A client timeout may lack SQLSTATE, and a lost commit reply requires rescan. Repeated contention or a batch persistently over budget could stall that pair. One report per call at the specified scale did not do so. The caller should defer failed pairs and revisit them.

## 6. One load and 100 committed transactions

scale.log records 105 batches of 1,000 inserts, two participants per call, one report per target, 20 other pairs and empty room tables. Each of 100 steps removed 50 calls. 100,000 calls, 200,000 participants, 105,000 refs and all 5,000 reports remained, with 5,000 reports marked answered. The isolated test schema is cleaned by the standard fixture.

| Duration in ms | Median | p95 | Maximum |
|---|---:|---:|---:|
| BEGIN through COMMIT reply | 69.48 | 142.95 | 247.05 |
| Pair lock lower–upper bounds | 62.91–68.05 | 133.65–141.29 | 237.50–244.14 |
| Report lock lower–upper bounds | 1.07–19.79 | 2.12–63.39 | 43.15–81.41 |

Client bounds span the end of the locking statement to COMMIT send, and its start through COMMIT reply. These are bounds on lock duration. Total measured transaction time was 7.83 s. EXPLAIN ANALYZE replayed statements in rolled-back transactions. Pair lookup used small table scans (0.269 ms), due used friendship and line PKs (0.460), selection scanned calls_pkey in ID order (9.852), participants used a PK bitmap (1.331), calls used calls_id_kind_key with 50 report trigger invocations (50.145). The empty selection filtered 100,000 unrelated rows (68.924 ms), followed by the work check using calls_friendship_id (0.567 ms). That empty scan is a scaling risk beyond the measured size.

## 7. Precheck

The base used two reads in a REPEATABLE READ snapshot. The viewer form now reads c.* and known with the same room aliases and retains the entire internal row on success. The no-viewer read under the lock and sameMintSnapshot still use the prior projection and compare state, accept marker, provisioned flag, nonce, SID, pending nonce and cleanup. The success object has extra internal fields. The consumer reads named fields and does not serialize the object. Refusal order after the initial 404 remains deadline, terminal state, accepting session and eligibility. compare.test.ts used the base files with import paths adjusted, in the same database snapshot for both versions. All 14 cases × three viewers matched for refusal details or success/due. See waits.log.

## 8. Static scan

route.test.ts uses production sources in memory. The unmodified tree passed. A second exclusive lockPairKeys was detected. An exclusive lockErasePair on the actual friendship and its imported alias both went undetected by S0-11. scan.test.ts additionally checks a row-first call and another job. The literal inventory at lock-sites.test.ts lines 20–23 checks only one file and only the two kinds in order. The pair helper is allowed in db.ts but absent from keyTakers. Register it there and restrict calls to reviewed sites, with mutation tests for read and report paths, aliasing and reversed order.

## 9. Post-red changes

Compared b58aaf5e with the head. Existing expectations remain, with stronger mixed-batch, ringing, pending-work, purge and line checks. Required created_at and the disabled timestamp trigger repair setup. The temporary constraint change exercises the kind filter independently but does replace the ordinary practice/open shape in that one test. race.test.ts covers the valid shape separately. The original fixture would fail before the assertions. The 23503 case raises the named FK error from a participant trigger, which does not show a real concurrent cleanup reaching that catch. Once the step holds FOR UPDATE, a new FK writer must wait. A child committed during acquisition is visible on the last statement. A backward line and trigger-injected deadlock are also artificial. A real report cycle can end at the 250 ms lock limit before the server detects deadlock.
