feat(yaarian): T-041 S5c3 the closing of an account ends its call

Branch `agent/T-041-s5c3a-closing`. Critical area: `auth/**`, `calls/**`, `rooms/**`. No dependency change.

## What changes
- **The closing ends the account's one live call.** It is the last step, after the friend requests: the row is read with
  `FOR UPDATE SKIP LOCKED` and ended with `endLiveCall` (cause `hangup`, by the closed account, `closeRoom: "later"`). The
  other person gets an ordinary cancel, decline or hang-up. A ring that had run out becomes `expired`: the database time is
  read after the row is locked. No pair key is needed, because the account key is held exclusive and a pair's act on the
  call holds it shared. A row that a room repair or the ring sweep holds is not waited for; the must-end loop ends it.
- `registrar` now takes `Services`.
- **No missed-call push to a closed account** (its phone has the new account by then). Asked when the push goes out,
  `status <> 'closed'`, on the requests' pool also from the ring sweep (`Services.sendPool`). A suspended account gets
  what it got before. `delivery.ts` is unchanged.
- **F-T-041-1201:** a sign-in that ended while its token request waited (room probe or locks) gets 401 and nothing is
  stored. It is read once more after the last wait, without a row lock.
- Test data as migration 029 has it, and the S5b case is switched on (R1).

## A difference the other person's app does not show
The closing records the room and leaves the close to the maintenance pass (every second). Until then the other person's
"end" on that call answers 503, not 200. This is existing behaviour (`confirmRoomCleanup`): it is the same after the
must-end loop's endings, after a time-up until LiveKit confirms (read in the code, not run), and while the close of an
ordinary hang-up is on its way. The app ends the call for its person before it sends "end" and drops that error
(`CallController.ts`; read, not run). Cancel and decline are not affected. The twin test asserts the difference.

## Not built here
`friend.request.received` and `friend.request.accepted` (`friends.ts`) have no check when the push goes out: one queued
just before a closing can still reach that phone. For the backlog.

## Lock scan
There is one new lock of a `calls` row, without `lockCall`. The scan limits only the other modes (S0-8), so it accepts it;
54 sites, 0 violations.

## Tests
- `calls-closing.test.ts` (new, 13): each kind of call, ended by either side, with both sockets open: the right state, one
  event for the other person, nothing to the closed one by socket or push; a ran-out ring, expired by the closing or later
  by the sweep, pushes no missed call to a closed callee, and an ordinary missed call still pushes once; a held row is not
  waited for and the loop ends the call; a closing that is rolled back (handle taken, failed commit) leaves the call and
  tells nobody.
- `calls-end-races.test.ts` (+9, 20 rounds each): the closing beside hang-up, accept, ring sweep, clean-up, a third
  person's call, block, the 30-second loop, the must-end loop and a second registration of the same phone: one end, one
  event for each person, no deadlock. A third of the rounds start the writer first, a third the closing; the accept case
  asserts that both orders happened.
- `calls-end-twin.test.ts` (+6): a closed account reads to the other person like a hang-up, a cancel or a decline
  (events, pushes, GET, the four actions, token, report), but for the 503 above.
- `rooms-token-signin.test.ts` (new, 5): signed out or run out, during the room probe or while the call row is waited for.
- Changed existing tests: `calls-must-end.test.ts` (its way of closing an account) and `calls-held-row.test.ts` (the S5b
  switch), both R1; `replace.test.ts` (how its two direct callers build the registrar, no assertion); the twin file also
  spies out the registration limit.

## Results
- Full backend suite and `npm run test:e2e`, once each on 5a9c83ef (this branch plus S5c3b): 165 files passed, 1 skipped;
  2090 tests passed, 10 skipped; every e2e step passed.
- On this head (8c4819a1) by itself: `bash scripts/check.sh`, lint and typecheck green.
