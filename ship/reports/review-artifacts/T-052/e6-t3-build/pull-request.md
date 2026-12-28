# T-052 T3 — Clean up LiveKit rooms after the call row is erased

Base `8db07ae89f347a52a39a858c05a3db571eba9e9b`. Red tests `f27f6544`. Branch head `d907b0169ad46591e3c78c849fd59b08218a81f1`.

The webhook reads the call and its permanent reference in one statement. A live or retained call row uses the existing generation check. An erased call still has a reference, so participant joins use the existing removal path and a room-start event closes the room by name. An unknown name is ignored in either room scope. The sweep includes erased-call names in its ordinary batch and leaves duplicate names alone.

The room-start inbox row remains pending until a successful probe shows the room is absent. Closing and probing release the inbox transaction before contacting LiveKit. They take no call or pair lock for a name already known to be erased. If the call disappears during the live decision, the code classifies it once again using a fresh combined read. If deletion occurs while acquiring the call row lock, the live decision releases its existing locks before contacting LiveKit. Concurrent retries can both see absence and conditionally complete their inbox rows. T3 keeps the call reference and erases no call data.

## Identity and retries

Friend and practice creation both mint call IDs with `newOpaqueId("call")`, which uses 144 random bits. Migration 022 backfills `call_refs` and inserts the ID on every call INSERT. Its primary key also rejects reuse after a call row has gone. The application has no call-ID reassignment or pruning path for these references. Both sweep lookups can use the existing primary keys.

`retryInbox` runs inside the one-second maintenance loop and takes up to ten due rows at a time. Up to nine confirmed participant removals (`work = 'remove'`) run first, and one place stays available for a due check when both kinds are present. Either kind can use places the other leaves empty. A hundred due items require at least ten passes. Slow LiveKit calls or time spent in backoff can make that longer. An inbox row survives a restart and a timeout. Unconfirmed attempts back off from one to thirty seconds and claim the existing fixed-code alert at its configured threshold.

The existing partial `livekit_inbox_retry` index is on `retry_at` for pending rows. No existing index matches the removal-priority sort expression.

### Backlog measurement

With 50 older erased-room rows due ahead of an ordinary pending removal, the base processed the removal on pass six after 660 ms of uninterrupted passes. A scratch transform modeled an unresponsive erased-room path as a 40 ms delay per item outside the transaction, with the same queue order. The removal still came on pass six, after 2,685 ms. These timings exclude the maintenance timer. With T3's actual erased-room path it ran first on pass one, after 11 ms and before any slow probe for an erased room. The deliberate old-order fault makes the regression fail again. Prioritization is evaluated when a pass picks its batch.

Backoff cannot guarantee service for checks under strict removal priority. A failed removal first waits one second while a slow removal attempt can take up to five seconds, so an earlier failure can be due again before the current pass ends. A second regression seeds ten removals that LiveKit refuses and an undecided live-call join. The join is decided in that pass and nine failed removals remain pending with one attempt each.

A selected join check can still wait behind nine removals in its batch. Nine exhausted LiveKit removal budgets account for up to 45 seconds. Including the removal items' initial inbox decisions and bookkeeping, the sum of the configured budgets ahead of the check is 112.5 seconds at the defaults, or 607.5 seconds at the maximum `JOIN_CHECK_LOCK_WAIT_MS` setting. Each removal can spend up to 5 seconds on LiveKit, 2.5 seconds on recording, and one configured join-check budget on the inbox decision. These figures exclude selection of the batch, scheduler delays, and the check's own execution.

## Other room readers

- `occupancy.ts` starts from accepted call rows and skips a call that disappears by the locked recheck.
- `attendance.ts` only records an allowed join. Its updates for late leave and unknown attendance join to `calls`, so a missing call updates no row.
- `media.ts` reserves provisioning and cleanup against call-backed records. The erased-room decision closes directly from the inbox without creating either record.
- `routes.ts` rejects an absent call in the token precheck or the locked recheck, before issuing a token.
- The sweep-removal fallback keeps its verified participant target retryable if the call disappears before its removal bookkeeping.

## Verification

The real webhook tests cover denial after erasure, loss of the call between the first read and the decision, pending work through a listener restart, and two listeners with concurrent closes. A real LiveKit test creates a room for a deleted call and confirms the sweep removes it. The lock-scan fixture now matches the checked call-row read and still plants the same before-pair lock order fault.

- All 12 T3 tests passed with the four restored assertions. Comparison against `f27f6544` found no missing assertions.
- The broad run passed 81 files before it was stopped at the old deterministic join fixture. The corrected fixture passed all 133 scheduler cases, and the final targeted rerun passed 26 files and 829 tests. Across these runs, 1,474 tests passed in 82 unique files. The optional dedicated webhook-stack harness skipped its seven tests. The separate real LiveKit regression ran and passed against the local container.
- The lock scans reported 72 sites and zero violations. Yaarian workspace typecheck, lint and `git diff --check` passed. The full backend suite, full M1 run, and repo-wide check were outside this run.
- The branch is pushed. The dedicated `yaarian_t052t3_test` database drop was left running through its PostgreSQL checkpoint. Scratch logs are retained for review.
- After the T1 merge, the orchestrator's full server run found test 1305 in `pr105-astra-schedules.test.ts` red: its fake pool answered the combined read with no row, so the check threw before COMMIT. The fake now answers `{ state: null, known: false }` as the database does (change of an older test approved by the orchestrator; no assertion changed). With the check of the deadline after COMMIT removed in memory it is red again (`expected 'ignored' to be an instance of JoinCheckError`). At `9cfd47da`: `pr105-*`, `join-*`, `rooms/**` and `lock-sites*` gave 25 files, 748 passed; typecheck and lint pass. No other older fake pool reaches the new reads.

## Faults

Every fault ran separately in memory. Each log includes a `LOADED` line and the failing assertion.

| Planted fault | Test that failed | Observed failure | Log |
| --- | --- | --- | --- |
| Omit `call_refs` from webhook classification | Removes a signed join to an already erased call | The participant remained present | `fault-webhook.log` |
| Omit `call_refs` from the sweep | In `own_calls`, ignores unknown names and budgets erased rooms | The first pass closed zero rooms instead of one | `fault-sweep.log` |
| Read calls and references in two statements | Cannot mistake a newly committed live call for an erased one | The webhook closed a room for a live call that committed between the reads | `fault-split.log` |
| Complete a room-start row before probing absence | Retries after a restart when LiveKit keeps the room | Expected pending with one attempt, got done | `fault-early.log` |
| Treat an unknown room name as erased | In `exclusive`, ignores unknown names and budgets erased rooms | The webhook closed the unknown room | `fault-unknown.log` |
| Restore due-time ordering alone | Serves a pending live-call removal in the first pass despite 50 slow erased-room rows | The participant remained present | `fault-priority.log` |
| Give every place to removals first | Checks a due join in the same pass as ten failing removals | The undecided join stayed pending | `fault-fairness.log` |
