## T-041 S6c1a: the first yes to a practice request

**For users:** nothing yet (practice calls are still switched off).

**What changes**
- `POST /v1/talk-requests/:id/actions` takes `accept`: steps 1 to 7 of design section 9 in that order. A request becomes exactly one practice call, in one transaction. Steps 4 to 6 are in `calls/practice-start.ts`, which the lock scan now allows as the second place that writes a call as `accepted`.
- The facts come from one statement in `talk/facts.ts`, built from the pieces of the create's statement.
- Replies: 200 `TalkCallView`; the asked person's own reasons (`practice_off`, `email_not_confirmed`, `conflict`), one word (`not_available`) for everything about the other; a request whose time is over is stored `expired` and answers `conflict`; a room that is not ready answers 503 and the reconcile loop goes on.
- New setting `PRACTICE_CALL_MINUTES` (30, at most 60).
- Two tests in `talk/end.test.ts` changed on purpose: they expected `accept` to be a 400.

**Not in this slice**
- A second yes answers `conflict` (the repeat is S6c1b), and the other open requests of the two wait for the timer's sweep (S6c1b).
- **The late yes** gets its tests only in S6c1b: the time judged after the row is locked, a yes in time that commits later, and the time kept from the first read when the insert waited past the end.
- The accept beside blocks, closings, sign-outs, creates and a friend's ring in every order (tests 7, 8, 10b, 13): S6c2.

**Faults planted (each turns a test red):** another length of the call; a second reading of the clock; another session's mark; `accepted` not told; no room; no 503; a held request found; the asker may accept; the row not read again; no row lock; no pair keys; `expired` not committed; own state judged before the end; B's running call answered like A's; each fact about A or the pair left out (bar, email, adult both ways, suspension, block, sign-in, friends, both languages); the limit compared as at the create; no daily limit; an INSERT that raises; the loser commits; no step 6.

**Limits:** no test can tell whether A's running call is read: without that fact the database's rule of one live call gives the same reply and the same rollback.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
