fix(yaarian): T-041 S5c3c small points of S4c and S5c2, and the texts the closing made untrue

Branch `agent/T-041-s5c3c-small-points`, on top of `agent/T-041-s5c3b-arrivals`. Critical area: `rooms/**`. No dependency change.
About 105 changed lines.

## What changes
- **F-T-041-922:** the pass that closes attendance rows without a leave picks and locks its rows with `SKIP LOCKED`. A
  row that somebody holds is left to a later pass; before, it made the whole pass fail at the lock timeout. Only
  attendance rows are locked, and the number of rows per pass is still bounded.
- **Texts:** `join-check.md` says what a failing closing pass logs (962) and that a held row waits for a later pass.
  README: a closed account's call ends with the closing; a block does wait when another request already waits for the
  call's row, with the measured seconds (1341). `finish-on-ineligibility.md` A4c ends the call by a block, since a consent
  delete alone ends nothing (1344). The `app.ts` comment on the maintenance pool names everything that draws on it.

## Tests
- `attendance.test.ts`: one held row stays open and the other two are closed, then the held one by the next pass (922,
  new); a write that is not tried with 900 ms left and a free table leaves no row (921, one case added).
- `calls-held-row.test.ts`: a ringing call with no time left is asked nothing and pauses (one case added); the 4 s count
  from the moment the row is taken, not from the start of the wait for it (new).
- `calls-must-end.test.ts`: a cause that is gone under the locks ends nothing, beside a call that must end (new).
- The last three go red, and only they, with the three breakages of 1343 applied.

Changed in existing tests: one title (`a leave that holds its row while the closing pass runs ...`; the pass no longer
waits for that row), the limit for an answered join from 1,000 to 2,000 ms (961: still well before the slow record's
3 s), and the two added cases above.

## Results
- `bash scripts/check.sh` exit 0, typecheck and lint green, the lock scan 55 sites, 0 violations (the new one is the
  `SKIP LOCKED` above).
- Targeted: lock sites, attendance, held row and must-end, 470 passed; backend, join-check document and webhook tests,
  125 passed.
- Full backend suite and `npm run test:e2e`, once each on 939b2efc: 165 files passed, 1 skipped; 2095 tests passed,
  10 skipped; every e2e step passed.
