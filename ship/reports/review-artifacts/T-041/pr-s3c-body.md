# fix(yaarian): T-041 S3c the ring sweep gets its own timer (CRITICAL path)

Fixes F-T-041-401 (D-311). Touches `calls/**` and `rooms/**`, so it needs the Astra and the Opus review.

## The problem

A call that rang and was not answered has to end after its ring time. The server did this inside the one maintenance pass,
after the room clean-ups. While LiveKit did not answer, the pass was busy for about 20 seconds, and the ring stayed live.
With one live call per person, both people were refused every other call.

A timer of its own was not enough: `expireRingingCalls` also waited, after its commit, for the LiveKit room close of every
call it had just expired.

## The change

- `app.ts`: the ring sweep has its own timer, every second (`RING_SWEEP_INTERVAL_MS`), never two at once. A failure is
  logged and the next one runs. Closing the server waits for a running sweep.
- `rooms/media.ts`: `queueRoomCleanup` is split. `recordRoomCleanup` writes the clean-up row; `queueRoomCleanup` calls it
  and keeps its arguments, order and result, so every other caller behaves as before.
- `calls/routes.ts`: only `expireRingingCalls` uses the row alone and leaves the close to `retryRoomCleanup`.

The `call.expired` and `call.missed` events are unchanged: queued after the commit, and they wait for nothing in LiveKit.

## The later room close

The close normally follows within one pass (about a second). **While LiveKit is down there is no bound**: a pass takes 10
due rows, oldest first. This harms nobody, because a call that was never accepted has no room from this backend:

- `CreateRoom` needs a provisioning row, and both places that reserve one require an accepted call.
- `auto_create` is false in both compose files (not checked for a deployed LiveKit).
- There is no token for such a call, and the join check refuses a call that is not accepted.
- Nothing waits for the clean-up row of an expired call: accept, the other actions and the token route refuse the call
  before they look at it, and block selects only ringing or accepted calls.

## Locks

The sweep takes ringing calls with `FOR UPDATE SKIP LOCKED`, then inserts into `room_cleanup`. Every holder of a clean-up
row lock holds the call row first, so the sweep waits for no row lock and cannot be part of a cycle. One test runs it beside
a room clean-up and a cancel.

## Accepted limit: the maintenance pool

The pool has 3 connections by default. The pass (1), the ring sweep (1) and the notice jobs (2) can want 4, and join checks
and the orphan-room sweep use the same pool. A sweep that gets no connection within 2.5 s fails, is logged, and the next one
comes a second later. The pool size is not changed. One test takes all 3 connections and shows this.

## Tests

- New file `ring-sweep.test.ts` (6 tests). On the code before the change, 4 of the 6 failed; the close test and the
  taken-connections test passed, because the sweep was inside the pass.
- Broken copies, each caught: sweep back in the pass; no overlap guard; close does not wait; timer not cleared on close;
  sweep closes the room itself; failure not logged.
- Typecheck and lint pass. 54 backend test files (771 tests) pass in one vitest process with 4 workers: the new file,
  `backend`, `sweep*`, `cleanup-*`, `pr159-*`, `rooms-s4*`, `join-*`, `room-generation`, `stale-room`, `admission*`, every
  lock-scan file and every file that builds the app with maintenance on. The other backend files were not run.
- `bash scripts/check.sh` passes, run on its own (83 passed and 1 skipped in the repository tests, which leave out
  `projects/`).

## Follow-up, not in this change

The log line of a failed ring sweep is `{"error":"internal"}`, the same as for the maintenance pass. A fixed code such as
`ring_sweep_failed` would tell them apart.

## Merge note

The open one-live-call changes also edit `expireRingingCalls` (its `SELECT`). Here only the clean-up line and the import
change there.

No package added or bumped.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
