fix(yaarian): T-041 S5c3d the missed-call check, one order of the 30-second loop, and tests

Branch `agent/T-041-s5c3d-review-points`, on top of `agent/T-041-s5c3c-small-points`. Critical area: `calls/**`,
`rooms/**`. No dependency change. 272 changed lines, most of them tests.

## What changes
- **F-T-041-1421:** the check "not to a closed account", made when a missed-call push goes out, now asks the delivery
  pool, as `chat.message` and `consent.mutual` do. Before, it asked the requests' pool, and the push was lost when
  requests had used that pool up. `delivery.ts` gives the mapping a name (`pushPool`); `Services.sendPool` is gone.
- **F-T-041-1441:** the 30-second loop starts no wait with an answer that misses somebody just let into the new room,
  also when the wait that ran there is by then too old.
- **F-T-041-1424:** the comment in `calls/must-end.ts` and the head of the race tests say what the closing does now.

## Tests
- Closing: the missed call goes out while the requests' pool is used up, and a closed callee gets none (four pools, the
  app's own sweep; red before the fix). A suspended callee still gets it. The call's row is taken only after the friend
  requests are ended (1423). Each of the last two goes red with its breakage.
- Loop: no wait after a silence (1441, red before the fix: 51 instead of 54); a return during a question does not end the
  wait that runs (1442, red without the guard's `!running`); a close waits for the pass under way (1064, red without the
  `await`).
- Races (1422): the closing and the clean-up pass in both orders, forced: the clean-up has the row, or the closing has it.

Changed in existing tests: in the closing, race and twin tests a closing that answers 503 is asked again, up to three
times (it waits for a key that every suite of the test database shares); the "clean-up pass" writer removes older clean-ups
first, so that a pass takes this round's call; two test helpers got controls (`rooms-arrivals`, `occupancy-start`).

## Results
- `bash scripts/check.sh` exit 0; typecheck and lint green.
- Targeted: closing, races, twin, arrivals, occupancy, lock sites, replacement, must-end and sign-in, 598 passed in 25
  files; the lock scan 55 sites, 0 violations.
- `auth/replace.ts` and `calls/end.ts` each load on their own.
- Full backend suite and `npm run test:e2e`, once each on 341e9b72: 165 files passed, 1 skipped; 2103 tests passed,
  10 skipped; every e2e step passed. (`check.sh` and the targeted runs above were on b1e1b493, one test commit earlier;
  the closing tests, typecheck and lint were run again after it.)
