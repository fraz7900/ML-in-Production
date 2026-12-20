# F-T-025-303 (MINOR, new): the "one total order" leaves out session rows, which ring delivery locks before accounts

Design test sketch (not executed). Review of PR #52 at db3c70f, `finish-on-ineligibility.md` §3 (lines 202-230).

## Evidence (main c4e3aea)

- Socket delivery runs one transaction per send. It takes `SELECT 1 FROM sessions WHERE token_hash = $1 FOR SHARE`
  (`delivery.ts:279`), then runs the event's `authorize` callback (`delivery.ts:284`).
- For `call.ringing`, `authorize` is `eligibleRing` (`calls/routes.ts:201`), which calls `lockCall`
  (`calls/routes.ts:192`), which calls `lockAccounts` on the caller and callee, then locks the call row. So this holder's
  order is session row, then accounts, then the call.
- §3 line 217 claims "One total order: accounts ... → calls ..." for "any number of concurrent moderators, scans and
  requests", and §1 lines 36-37 send account deletion through `setAccountStatus` or §1.1.
- Today nothing writes `sessions` while it holds an account lock: the deactivation trigger only notifies
  (`005_session_revocation.sql:15-23`). So there is no deadlock on main.
- The hazard is latent. If a deactivation (ban, or the listed account deletion) also deletes or expires the target's
  `sessions` rows inside the transaction that holds its account lock, then:
  1. T1: `setAccountStatus(B)` holds account B and runs `DELETE FROM sessions WHERE account_id = B`. It waits on B's
     session row, which T2 holds FOR SHARE.
  2. T2: a `call.ringing` send to B's socket (C rang B) holds B's session row FOR SHARE. `eligibleRing` then calls
     `lockAccounts(B, C)` and waits on B.
  3. The result is a cycle, and PostgreSQL aborts one transaction with `40P01`. If it aborts T1, the suspension rolls
     back. If it aborts T2, the ring is dropped.

## Proposed doc fix

Add `sessions` (FOR SHARE, socket delivery) to the §3 order before accounts. Add one rule: no transition writes
`sessions` rows while it holds an account lock. Session revocation for a deactivation is either done by the trigger's
NOTIFY plus the `accounts.status` check in `authenticate` (`auth/routes.ts:30`), as today, or by a separate
transaction after commit.

## Failing test sketch (for whichever slice first writes sessions on deactivation)

A7b(4): B is rung by C, and B has an open socket. Pause the `call.ringing` send after `delivery.ts:279` (session row
held FOR SHARE), before `eligibleRing`. Start `setAccountStatus(B, 'banned')`, which deletes B's sessions. Release
the send. Assert: no `40P01`, the ban commits, B's socket closes, and C's call ends with `ended`.
