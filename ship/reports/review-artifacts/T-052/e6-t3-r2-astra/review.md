# Astra review of T-052 E6 T3

Full slice from `09bc5e81b64b9492c1df252bdde52e85fc13d47e` to `24f89a4afa24eb4d56bc6faf30f04ff5bf4f09c6`. The separate repair comparison starts at `9cfd47da6d2f7d2a0bad24d2fef1f6889c165b66`. I treated T1 as the base and used only the requested local test database. All paths below are under projects/yaarian/services/backend unless otherwise stated.

## Ownership and erasure (original questions 1–4 and 6–7, rules 1–7)

- Both call creation paths (`src/calls/routes.ts:572` and `src/calls/practice-start.ts:16`) use the shared generator with 144 random bits. The durable protection against reuse is migration 022. The initial backfill under ACCESS EXCLUSIVE and the AFTER INSERT trigger write the exact text id to a primary key in the same transaction. A rollback exposes neither new row. No production writer deletes the reference or reassigns an id. This assumes the normal application and migration paths, not a DBA manually changing identifiers or deleting the reference.
- `src/rooms/join-check.ts:63–69` uses one SELECT with a one-row input and two left joins. Call state is NOT NULL by migration 001. An absent state plus a known id means erased. A row wins even if its reference is missing. Unknown names complete as ignored in both scopes. `src/rooms/sweep.ts:34–43` makes one UNION and checks exact names and listing multiplicity before taking the batch. A per-name probe with two results throws before deletion. The sweep does not change scope based on the environment flag. D-188 keeps it off outside development and test.
- The second transaction locks the pending inbox item, checks its current work and skips pair and call locks for a known erased name. If a retained call vanishes before reading parties or while waiting on the call row, both branches use `reclassifyMissingCall` with the same fresh combined read. Anything except a known erased id there throws. For a retained call the order stays inbox, account advisory keys shared, pair key shared, call FOR UPDATE. A pending creation invisible in the first snapshot cannot look erased. A committed new reference cannot land between two halves of the same statement.
- A refused join stores its synthetic closing and removal decision inside `change`. If the check fails, the existing fail-closed path uses the verified target. That path alone promises no new close after a database failure. On the normal path the target stays in memory. The closing key uses only room SID in a separate event namespace, so duplicate joins cannot reactivate a completed close while its row exists. Completed events are pruned after an hour, so later delivery can repeat safe work. An empty SID fails webhook projection (400) or the real media adapter's nonempty SID schema. Synthetic checks assume LiveKit assigns a unique SID per room generation. The database alone does not enforce that fact.
- A pending close addresses its stored name. It may close a newer room of that same **erased** id. That is intended. The pre-existing D-160 residual for a delayed delete during repair of a retained call is separate. No new pair, call or inbox lock spans a media request in the erased branch. The existing media cleanup of retained calls has its own locking rules.
- `closeErasedRoom` probes, optionally tries a name delete and probes again. A rejected delete alone proves nothing. Only observed absence allows completion. Failed or late probes leave work pending. If the final record write fails, the conditional update has not been confirmed and the original row remains retryable unless already completed. Backoff grows from 1 to 30 seconds. A sweep or webhook redelivery can attempt a pending item sooner. The maintenance timer runs each second without overlapping passes per server (`src/app.ts:406–421`).
- No new log call or free-form error is introduced. The existing fixed-code alert is claimed per inbox row via a conditional update. It is not one alert per person or room. The earlier limitation on a rolled-back alert claim in join-check.md section 10 still applies.

## Other readers (rule 8)

- `occupancy.ts:125–135,150` starts with accepted calls and skips a missing live lock result or changed state/SID.
- `attendance.ts:38,56–79` only opens on an allowed practice join. Leave and unknown-close updates require a matching call.
- `media.ts:269–282,369` relies on call-backed cleanup and provisioning. T3 creates neither for erased names and does not use retained-call repair to close them.
- `routes.ts:39,45` and `mint-precheck.ts` refuse a missing call before token issuance and check again under lock.

## Test review (original question 8 and repair question 7)

The repair adds cases, fixes the duplicate's sort position and adds a real-SID comparison. The only replaced expectation changes the first two observations to erased then remove. The test still runs exactly one pass, observes removal second, requires absence and a done row. The lock scan checks the substituted text changed and exercises the same removed and reordered lock. The schedule fixture now returns a nonempty result for the exact lock and a one-row unknown classification. The 1305 fake still advances time at COMMIT. Assertions in these older files did not change.

The stub deletes by name and supports recreated SIDs. Unlike the real adapter it does not itself probe after DeleteRoom or automatically clear a separate participant array. The outer probe and absence of a named room decide completion. The stub cannot establish real transport behavior or real SID uniqueness. The split-read test inserts on a matched database helper after its read and asserts the insertion happened. The swept duplicate test's barrier has a fallback timer, so the direct two-row count and concurrent retry probe matter.

## Results and limits

**PASS** at 24f89a4a. The structured record in `result.json` lists 1130–1134 and the new MINOR 1150. The existing follow-ups 1135–1137 are not new findings. I read the Opus delta result after my independent first pass.

### Queue (original question 5, repair question 2)

The comparison runs the same T3 handlers with only the selection SQL changed in memory. Each fixture has one old start for a current live room, one old start for an erased room, and 12 removals refused throughout. The finite case inserts 20 joins before the removals. The stream adds three new joins before each pass. Future retry dates are made due between passes to simulate a pass longer than the pause. The logs give cumulative [pass, joins done, removal attempts, minimum attempts per removal, room starts done].

| Selection | First and last of 20 joins (pass) | First removal (pass) | Live and erased starts (pass) | Stream after 24 passes (joins, starts) |
| --- | --- | --- | --- | --- |
| T1 order | 1, 3 | 3 | 1, 1 | 69, 2 |
| 9cfd47da order | 3, 22 | 1 | 1, 2 | 22, 2 |
| Head | 1, 7 | 1 | 7, 8 | 72, 0 |

One hundred due erased starts alone with empty inventory took ten passes. With 3 new joins each time, all 12 removals had 14 attempts each after 24 passes. Both starts were still waiting with no slots. Both finished on pass 25 when the arrivals stopped. This can continue indefinitely **also for live room rechecks** while higher-priority work fills the batch. This follows the approved order. No age alert is claimed for an item that is never attempted. With finite arrivals and successful bookkeeping, due times rotate within each class as retries move back. If writes cannot advance retry_at there is no universal fairness guarantee. Two workers can select identical batches and duplicate attempts. They do not double guaranteed throughput.

I prefer the approved first check because it puts the oldest due join before any refusing removal. The first removal can wait behind one check. That bound does not describe all removals. The eighth removal can miss a pass with three checks. Under saturation the second and third checks have eight and nine rows ahead of them respectively. The original nine *resumed removals* could use 45 s of media budgets or 112.5 s total at defaults (607.5 s maximum configuration). T1 could have zero ahead of the oldest due check or up to nine older rows within a selected batch. The head's first join can also consume a 2 s commit allowance and a removal phase on denial, so the builder's 100 s for eight rows is not a general upper bound. With one such join and seven resumed removals, phase budgets sum to 102 s at defaults and 542 s at maximum. The third check can add another 14.5 or 69.5 s. These are sums of configured waits, not measured wall times or end-to-end guarantees.

### Stored close, retries, removals and operator recovery (repair questions 3–5)

- A real row lock held over a simulated deletion was observed through this schema's own waiting session. COMMIT closed only the erased room and reuse of the name hit call_refs_pkey. ROLLBACK preserved the live room. A failed refusal update rolled back the inserted close. The webhook then answered 503 and removed from memory. A successful removal observed both committed rows with FOR UPDATE NOWAIT while the pair was locked exclusively elsewhere.
- A normal erased join awaits removal and bookkeeping but does not wait for closing the whole room. It adds one insert to the decision. The duplicate completed event gave 204 with no second removal. The same SID on a later join did not reopen a completed close. Empty SID gave 400 with no intake. Case changes, a trailing space, shortening and lengthening the name closed nothing. A room-start webhook itself can wait for the close and recording, unlike T1's ignored event. A hung first probe left one attempt pending and a late reply triggered no deletion. The separate adapter probe below covers a late reply *inside* close.
- Two retry workers reached close on the same pending event with its inbox row available. Both saw absence after deletion. In the replacement case, two swept removals stayed pending across three rounds of refusal and raised two alerts total. The old rows ended and one synthetic replacement check remained. After that replacement and its room also refused cleanup, the alert count rose to four, one each for the new removal and close. All rows ended after absence. The initial unsynchronized test assumed both workers selected the old rows. It could also see a follow-up close. The saved probe synchronizes both observations before either worker records the replacement.
- The README query as written returned zero with no stuck item, zero for an alerted retained call, two for the stuck erased room, zero on recovery. It shows call id, kind, work, attempts and received time. Inbox work and receipt time add operational detail relative to the provisioning view. No identity or SID is selected. A retained call here is excluded. Before manual deletion, confirm the name is in this database's call_refs, especially on shared development LiveKit (known 1136).

### Reproduction and checks

Run from the worktree root with these files under `data/t052-t3r2-a/`. Each database run uses only `yaarian_t052t3r2a_test`. All transforms are in memory with `--no-fsModuleCache`. Logs give injected test names. Transformed line numbers can point at unrelated lines in the unmodified test file. Use `extra.ts` for the probe source.

- `npm run typecheck` and `npm run lint` from projects/yaarian both exited 0. `git diff --check 09bc5e81b64b9492c1df252bdde52e85fc13d47e HEAD` exited 0.
- `bash data/t052-t3r2-a/check.sh` exited 0. 62 files, 1,313 passed, four real LiveKit cases skipped by name, dedicated stack file excluded. 72 lock sites, zero violations. Node emitted MaxListenersExceededWarning for Client and BoundPool during the run.
- `bash data/t052-t3r2-a/probes.sh` runs head and two order comparisons. Head 10 passed and 1 deliberate red for 1150, both comparisons 2/2 passed. Read head.log even if the last command succeeds. On the unmodified production adapter with a stubbed fetch, advance the join clock on the DeleteRoom reply. The log shows ListRooms at 0, DeleteRoom at 0, ListRooms at 5001. The row remained pending with one attempt. Passing the existing mayAsk predicate into close would let the adapter check before its internal probe. No incorrect settlement was observed. The documented R8 rule explicitly covers participant removal, so this is a hardening suggestion for the new room close.
- `bash data/t052-t3r2-a/faults.sh` runs six separate mutations. The script reports markers and assertions, with individual Vitest results below. No package installation, real LiveKit, full server suite, M1, repo-wide check or CI run by Astra.

| Mode and log stem | Mutation | Failed / selected | Observed assertion |
| --- | --- | --- | --- |
| parties | Throw on missing parties | 1/2 | join 503 instead of 204 |
| reclass | Throw after row-lock miss | 1/2 | committed deletion 503 instead of 204 |
| limit | Give removals eight reserved places | 1/2 | two joins instead of three |
| skip | Leave a present room pending without a close attempt | 1/1 | room still present |
| replay | Reopen a completed close on same-SID conflict | 1/1 | one pending instead of zero |
| clock | Omit observed-time check on result | 2/16 | scheduler 204 instead of 503 and 1305 ignored instead of JoinCheckError |

All six show LOADED and AssertionError. The first five are independent of the builder's tables. The clock mutation additionally checks the two older schedule fixtures.

The single command `node data/t052-t3r2-a/drop.mjs yaarian_t052t3r2a_test` returned DROP, exit 0. No other connections ended. Git status was clean and the ignored evidence folder remains for copying.
