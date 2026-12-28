# T-052 T3 — Clean up LiveKit rooms after the call row is erased

Base `09bc5e81b64b9492c1df252bdde52e85fc13d47e`. Branch head `24f89a4afa24eb4d56bc6faf30f04ff5bf4f09c6`. Fix pass 1 starts at
`9cfd47da`: tests `947d4251`, repair `af04d736`, and `24f89a4a` only moves a README block. No change in `packages/shared`, no migration, no package. T3 erases no call data and
`ERASING=all` stays refused.

## What it does

The webhook reads the call and its permanent reference (`call_refs`) in one statement. A live or retained call row uses the existing
checks. For an erased call the room must go; an unknown name is ignored in either room scope (D-188).

- A join is refused and the participant removed on the existing path. The same transaction stores a `room_started` check for that room,
  so the room is closed too, also when its `room_started` event was lost.
- `room_started` closes the room by name. The row stays pending until a successful probe shows that LiveKit has no room of that name,
  also over a restart. No database lock is held while LiveKit is asked, and no pair key or call row lock is taken for a name already
  known to be erased.
- The sweep includes erased-call names in its ordinary batch and leaves doubled names alone.
- If the call goes during a live decision it is classified again with a fresh combined read.

## Why closing by name is safe

Call ids come from `newOpaqueId("call")` (144 random bits). `call_refs` keeps every id (migration 022) and its primary key rejects
reuse, so a room of an erased call's name never belongs to a live call.

## Why one closing per room SID is enough

The stored event id is a hash of the room SID; a second join of the same room does nothing (`ON CONFLICT DO NOTHING`). The row ends
only after a probe made after it was stored found no room of the name, so the room of that SID is gone. A room made again has a new
SID and so a new row. This rests on LiveKit giving a SID to one room only: the real-container test opens the name again after closing
it and gets another SID.

## The order of a `retryInbox` pass

A live join is decided inside the webhook request (`app.ts` wires `check` into the listener; `webhook.ts` calls it), not by
`retryInbox`. The order below is for what that request did not finish (a failed or interrupted check, removals to repeat) and for
stored follow-up rows. The sweep decides its own rows directly.

Ten due rows: one check, up to seven removals, two more checks, then the rest by `retry_at`. Among checks `participant_joined` goes
before `room_started`, **also among the rest**: there a `room_started` goes after the left-over removals too.

- The first due check has no row ahead of it. A removal waits for one check at most.
- The second and third checks can wait behind the first check and seven removals: 100 s of configured budgets at the defaults (540 s at the largest
  `JOIN_CHECK_LOCK_WAIT_MS`), without batch selection or scheduler delay.
- Cost: `room_started` rows (the closing of erased rooms, and a re-check of a live call's room that could not run at once) wait while
  three or more joins are due and joins and removals fill the ten places.

Attempts that are not confirmed back off from one to thirty seconds and claim `room_cleanup_stuck` once. The only fitting index is
the partial one on `retry_at` for pending rows; none matches this sort expression.

## Other room readers

- `occupancy.ts` starts from accepted call rows and skips a call that disappears by the locked recheck.
- `attendance.ts` only records an allowed join; its updates join to `calls`, so a missing call updates no row.
- `media.ts` reserves provisioning and cleanup against call-backed records; the erased-room decision creates neither.
- `routes.ts` rejects an absent call in the token precheck or the locked recheck.
- Two swept removals of one participant of an erased call are both kept: without a call row there is no lock to look for the other
  one under. Both end when the participant is gone.

## Operator

The backend README now has a query for an erased room that stays (`room_reconciliation` does not show it). `docs/join-check.md` has a
dated note that `call_refs` is in scope.

## Verification

At `af04d736` unless said otherwise.

- `erased-call.test.ts`: 18 passed. Before the repair (`947d4251`) 5 were red.
- `src/rooms`, `room-*`, `rooms-*`, `join-*`, calls, webhook, sweep, occupancy, `stale-room`, `lock-sites*`, `pr105*`, `pr111*`:
  62 files passed, 1 skipped (the dedicated webhook-stack harness); 1321 tests passed, 7 skipped. Run before the commit, on the
  committed code.
- Typecheck and lint pass at the head; `git diff --check` is clean.
- The README query was run as written against a stuck erased room: it lists that room and no row of a live call.
- Not run: the whole backend suite, M1, the repo-wide check.

## Faults

Planted in memory; each log has a `LOADED` line.

| Planted fault | Red |
| --- | --- |
| No closing stored after a join | closes after a join alone |
| One closing per room name, not per SID | closes after a join alone, made again |
| Due time alone orders a pass | both "joins before older erased rooms"; "despite 50 slow rows" |
| Every place to removals first | 12 refused removals; "despite 50 slow rows"; "ten failing removals" |
| The oldest check of either kind takes the check places | both "joins before older erased rooms" |
| The rest goes by due time alone | the case with 0 removals |
| Catch for an erased call removed (`swept-404`) | swept participant that cannot be removed |
| Look for another removal without the call lock | two swept removals |
| Refused join not stored as a removal (`no-mark`) | refused removal made after a restart |
| Sweep touches a doubled name (`sweep-twice`) | both scopes, in 10 of 10 runs |
| `call_refs` left out of the sweep | both sweep cases; the real-container test |
| Unknown name treated as erased | both sweep cases; the split-read case |

Faults of the first build that this pass does not touch (webhook without `call_refs`, two statements, row done before absence) were
not planted again.

## Size

Fix pass: 160 lines added, 8 removed. Whole T3 against the base: 511 added, 27 removed, of which tests 399 added, code 94, docs 18.
