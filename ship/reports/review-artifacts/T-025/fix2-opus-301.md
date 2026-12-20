# F-T-025-301 (MINOR, new): the §5 N-call bound leaves out other moderations, pool waits and the retry race

Design test sketch (not executed). Review of PR #52 at db3c70f, `finish-on-ineligibility.md` §1.1 (lines 69-80) and
§5 (lines 298-309).

## Claim under test

§5 line 299-301: room i is removed by commit + ceil(i/k) x T_close + W, "where W <= one T_close is the wait for slots
held by scan cleanups (0 when no SQL edit is being swept)". Outage: "the 204 returns after (ceil(N/k) + 1) x 8 s at
most", with `curl --max-time 60` covering N <= 24.

## Gaps (all on main c4e3aea)

1. Concurrent moderations share the limiter. §1.1 line 76-77 makes `INELIGIBLE_CLEANUP_CONCURRENCY` one process-wide
   limiter. Two admin requests (A with N_A calls, B with N_B) that commit together queue on the same 4 slots, so the
   last room of the second is at about ceil((N_A + N_B)/k) x T_close, not ceil(N_B/k) x T_close + W. That is the
   concurrent-moderator case that F-T-025-201 is about.
2. Pool connect waits. Each `cleanRoom` calls `transact(pool, ...)` (`rooms/media.ts:210`), and the pool has 10
   connections with a 2.5 s connect timeout (`app.ts:44`). During an outage the pool also serves the 4 limiter slots
   (each held for T_close of about 8 s), the serial maintenance `retryRoomCleanup` (`app.ts:109`,
   `rooms/media.ts:244`; also about 8 s per row), the socket-authorisation gate (`delivery.ts:33`, `233`, `276`; up to 4),
   the scan's own transaction, and token mints that clients retry across a 2 s probe (`rooms/routes.ts:29`, `55`). A slot
   that waits about 2.5 s for a connection and then runs a full close takes about 10.5 s, so the outage response is up
   to (ceil(N/k) + 1) x 10.5 s. For N = 24 that is 73.5 s, more than `--max-time 60`. The doc already says a client
   timeout changes nothing. The "at most" wording is what is wrong.
3. The limiter hand-off is not specified. W <= one T_close holds only if a freed slot goes straight to a waiting
   moderation cleanup and the scan uses a try-acquire that never queues. The existing `Gate` hands slots over directly
   (`delivery.ts:39-56`) but has no try-acquire. A naive semaphore lets the scan take a freed slot first, so W has no
   bound while SQL edits are being swept.
4. Retry race. A new `room_cleanup` row is due at once (`004_call_media.sql:12`, default `retry_at =
   clock_timestamp()`), so maintenance `retryRoomCleanup` (serial, not under the limiter) can lock one of the calls
   first (`rooms/media.ts:198`). The limiter slot for that call then waits on the call lock. This is bounded by one
   T_close per affected slot, but it is not in the formula. Tier A and Tier B hold maintenance or cleanup retry, so no
   stated test sees it.

## Proposed doc fix (no new pass needed; can go in the T-025.1 brief)

- Define W as the wait for slots held by any other user of the limiter (scan cleanups and other moderations), and
  state the hand-off: slots pass directly to queued waiters, as `Gate` does, and the scan only try-acquires.
- Add the pool term to the outage response bound, or give ineligibility cleanup its own small pool, and say "about"
  rather than "at most".
- State the pool budget: 4 cleanup + 4 socket authorisation + 1 maintenance + 1 scan = 10, equal to the pool `max`.

## Failing test sketch (T-025.1 / T-025.3b)

A4g, two moderations, maintenance and scan off. The test `Media` delays `close()` by 1.8 s. Account A has 4 accepted
calls and account B has 4 others (8 accounts in all, no shared call). POST the admin route for A and for B at the
same moment. Assert: never more than 4 `close()` calls in flight, and both 204s within ceil(8/4) x 1.8 s + 1 s =
4.6 s. With the current wording, B's bound (ceil(4/4) x 1.8 s + W, W = 0 with no scan) is 1.8 s, and one of the two
requests misses it, so the test shows that the stated bound does not hold.

A8c, pool budget during an outage. Fill 6 pool connections with fake RPC-bound holders, each held 8 s. Suspend an
account with N = 8 calls while `close()` hangs 2 s per RPC. Assert that the 204 arrives within the restated bound,
including pool waits, and that every row is still present and retried.
