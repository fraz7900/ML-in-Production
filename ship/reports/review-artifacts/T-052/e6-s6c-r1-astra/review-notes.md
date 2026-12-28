# T-052 E6 Astra review evidence

See result.json for the verdicts by full head. Commands are relative to the worktree root. The shell scripts give each invocation a literal, new log name in data/t052-s6c-a. To repeat a script use fresh log names. The scripts use the designated slot, port 5433 and the assigned test database. Faults load through a Vite pre-transform in this directory and print LOADED. No tracked source edits.

## S6c

The only product delta is call-step.ts. There are no new locks. Every attempt begins fresh, takes the same exclusive pair lock, checks due, selects eligible friend call rows in ID order and then deletes participants and calls. A count mismatch throws inside the transaction. A stop after rollback leaves both kinds of row intact. A second worker can take the batch before the retry, which then sees nothing left. There is no reuse of the previous selection.

| Path | Observed or read outcome |
| --- | --- |
| 57014 then 55P03 or 40P01 then success | Third attempt commits one call |
| 55P03 then 57014 then 55P03 | retry_later, unchanged rows |
| 57014 then 57014, 22012 or 23505 | Original second code thrown |
| 57014 then provisioning FK 23503 or pending cleanup | waits_for_room |
| Cutoff moves back before or inside retry | not_due with no partial delete |
| Pair held shared between tries | Two lock failures and retry_later |
| Worker wins or process stops between tries | nothing_left or safe restart |

At most three attempts. Each starts its one-second budget after checkout. ROLLBACK has a 500 ms grace window and ordinary reads a client margin of 500 ms. About three seconds is an estimate. A client read timeout can have unknown commit outcome (known 1602). The smoke case used 2,000 rows with a synthetic 57014 on every multi-row delete and advanced 20 calls in 432 ms. A real one-second timeout per batch costs at least one second per fallback. A single call that cannot fit still throws, so an expensive first eligible call can delay later calls.

Five 260 ms consent waits demand 1,300 ms. Two 600 ms waits demand 1,200 ms. Their expected result is timeout. A stall of roughly 400 ms around the first 600 ms wait can move expiry between statements and change the expected PostgreSQL code into a client timeout. Fifty 30 ms row waits demand 1,500 ms, with roughly 970 ms for other work in the single-call retry. The consent lock observation has a shorter 250 ms lock timeout. Per-case schemas isolate consent triggers. The call tests use finally for DDL cleanup and close their schema after the suite. Hard process death can leave that schema. Both timed files passed again with the README readers. No prior assertion removed. The staff helper now tolerates a lost commit reply only after seeing the profile stamp.

| Row | Plant and proof |
| --- | --- |
| 1 | budget, 1.8 s total, wrong success |
| 2 | order, account key before era, observed 1 key |
| 3 | late by 45 minutes, both +1 minute cases fail |
| 4 | map marks retained handle emptied, extra column |
| 5 | scan exempts consent folder, misses off.ts |
| 6 | small retries two, wrong count. mix escapes, see 1621 |
| 7 | room allows ended state, count tolerates one missing, deadline doubled. All caught. retryCount escapes, see 1620 |
| 8 | q and view cache one side early, susp requires closure, successor hides an older profile. All caught |
| 9 | retry and lost inject first cancellation and post-commit loss. Both recover |
| 10 | ring returns conflict on disappearance, 409 vs 404 |
| 11 | linked drops outgoing blocks. Existing staff code test catches it. README checked manually |

The scan rejects an import alias, a re-export elsewhere and raw exclusive SQL. It misses an alias exported in db.ts, a wrong account join and raw shared SQL, and rejects a harmless line wrap. See detail-scan.log and existing 1604. The README applies to the staff menu with invitations on, the latest closed handle, a different staff account, personal confirmation and no living successor. Erasure preserves the handle. Linked re-registration may transfer it to the new account. Plain registration does not restore the deleted line.

## Joins

compare.py and joins.log compare added and removed lines per file. S5, S6a1 and S6a2 match exactly. The two lock files from old S6c already exist with identical blobs at S5. All remaining S6c changes match. Main's changes survive. The shared consent test retains both the S4 repairs and S6c tests. S6a1 changes the import inventory to allow only the work predicate consumer and still checks that the step has no production caller.

S4 checks work unconditionally before its final transaction succeeds. S6a1 applies the same clock-independent expression under pair keys inside DELETE. The outer alias f cannot shadow consent_erase_row. An adverse clock can delay necessary work until due again. It cannot cause a cascade over work still visible in that expression. The final account UPDATE counts every mapped direct account reference that goes, with the documented invitation exception, plus the receipt hash. Migration files are sorted and validated by name and duplicate number. Gaps are allowed. The two new call indexes are in the schema inventory. ERASING=all still throws in config.ts.
