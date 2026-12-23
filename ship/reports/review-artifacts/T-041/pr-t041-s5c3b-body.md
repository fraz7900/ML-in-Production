fix(yaarian): T-041 S5c3b who has arrived is remembered for the call

Branch `agent/T-041-s5c3b-arrivals`, on top of `agent/T-041-s5c3a-closing`. Critical area: `rooms/**`. No dependency change.

## What changes
- **F-T-041-1081, 1301 (D-431):** the 30-second loop remembers who has arrived for the CALL. A look while the call has no
  room yet, or a new room, forgets nobody, so only a first arrival begins the 30 seconds anew. The count itself stays with
  the room.
- One thing stays with the room: an answer that was already on its way when somebody was let into that room, and does not
  show them, starts no wait. It only stops a wait from starting; it never ends one that runs.
- The memory of a call is dropped when the call is no longer accepted.
- It is memory only, as before: after a server restart the loop behaves as it does today.
- **F-T-041-1321:** without maintenance no loop runs, so nothing is made that would remember anything.

D-431 makes this repair a condition for switching `CALL_OCCUPANCY_ENABLED` on. The switch is not touched here.

## Tests
- `rooms-arrivals.test.ts` (new, 8), the loop on a clock of its own: the look before the room (1301); a new room, where a
  return moves nothing and somebody new begins the wait anew; forgotten when the call ends (arrival before or after a
  look); 2,000 seeded schedules (seed 41105) with a late or replaced room, each due exactly 30 s after the last new
  arrival or room; with a database, the memory is made only with maintenance (1321).
- No existing test changes.

## Larger runs: one call, the real loop, virtual time (10,000 schedules each)
Never ends a call with two people in it, before or after. Seed 1, without the repair -> with it:

| room | longest wait | over 36.5 s |
|---|---|---|
| there from the accept | 35.0 s -> 35.0 s | 0 -> 0 |
| comes up to 2 s after the accept | 62.4 s -> 34.9 s | 300 -> 0 |
| replaced once | 91.6 s -> 64.7 s | 3550 -> 2330 |

Seed 2 with the repair: 36.0 s, 34.9 s, 65.0 s. With a replaced room the long waits that remain are the count starting
with the new room, which is intended. With 15 % errors and 30 % slow answers the figures are the same before and after.

## Results
- Full backend suite and `npm run test:e2e`, once each on 5a9c83ef: 165 files passed, 1 skipped; 2090 tests passed,
  10 skipped; every e2e step passed. `bash scripts/check.sh`, typecheck, lint and the lock scans (54 sites, 0 violations)
  green.
- The case files of the S4d rounds (arrival and room, real database): 7 of 7 pass; without the repair the two cases of
  1081 and 1301 fail (63 s instead of 33 s).
