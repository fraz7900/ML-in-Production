## T-041 S6d1: the whole way of a practice call, from the asking to each ending

Stacked on `agent/T-041-s6c2-yes-beside-others` (10470d80), with `agent/T-041-s6e1-setting` (00a94fb6) merged in. Tests only: one new file, `talk/whole-way.test.ts`.

### What this brings for users
Nothing yet: practice calls stay switched off.

### What changes
Nothing in the server. No row showed a hole.

### What the tests do
Through the real routes, two sockets, the app's own loops and its webhook listener, with the room service stood in: a call is made by asking and accepting, both get a token, then it ends.
- **The endings:** suspension, ban, restriction and the switch (all by SQL); a block by either; a closing of either; the time; a hang-up by either.
- **Each time:** ended within 5 s with the right `end_kind`; no token for either; both joins refused; a clean-up recorded and the room gone; each of the two then makes a new call with a third person.
- **Same as a hang-up** for suspension, ban, restriction, block and closing: what the other person gets from that moment (events, the call, "End", a token, the request) is the same as after that person's own hang-up, ids and times apart.
- **A request still open** when each of those causes comes (the time apart): the yes makes no call.
- **The personal switch:** switched off after the asking, a shown request can still be accepted.

### Named elsewhere, not written twice
For calls put in by SQL: which cause and which person count (`calls-must-end.test.ts`), the loop's timer and failures (`calls-must-end-app.test.ts`), every fact of the token and of the join (`rooms-kind.test.ts`), a block against an ordinary end for friend calls (`calls-end-twin.test.ts`).

### Faults, each red
The must-end query without suspended accounts · without banned · without restrictions · without the switch · an account end that names nobody · a restriction end that names nobody · a block stored as a hang-up · a block that names nobody · a closing that names nobody · the time stored as `lost` · a hang-up stored as `lost` · a token for a call that is over · a join allowed to a call that is over · no clean-up recorded (each of the two ways) · an ended call still counted as live · a yes that looks at the person's own switch · and for open requests: a suspended account signs in and the yes is not judged; a block, and a closing, leave the request open and the yes is not judged.

A fault of one layer alone does not turn the block, closing and suspension rows of the open requests red: the request is ended, the session is gone and the yes judges again. Those faults take the layers away together.

### Results
All at the head, 2d2ae30b:
- Full backend suite: 2521 passed, 10 skipped (180 files passed, 1 skipped), with `--maxWorkers=3 --testTimeout=15000 --hookTimeout=15000`.
- `npm run test:e2e` passed (23 `PASS` lines, exit 0); `bash scripts/check.sh` passed.
- `src/talk/`, `src/lock-sites`, `src/accept-marker`: 793 passed, lock scan 64 sites, 0 violations; typecheck and lint clean.

### Limits
- The room service is the stand-in of the other tests. The real LiveKit is `scripts/e2e-practice-call.ts` (S6d2).
- An open-to-talk call does not exist yet; "open request" here is a pending practice request.
- The end by the time is made by moving the call's times back in SQL.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
