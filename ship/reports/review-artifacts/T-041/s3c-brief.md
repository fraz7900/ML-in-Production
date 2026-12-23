# T-041 S3c: the ring sweep gets its own timer (backend)

Finding: F-T-041-401 (`data/reviews/pr205-opus-r1.json` in the main checkout). Decision: D-311.
Branch `agent/T-041-s3c-ring-sweep` from `origin/main` (fetched). It does not need #205.

Read-back first: answer the five lines (goal; larger feature; what must not be touched; what depends on it; what you do not know) and STOP until you get an answer.

## The problem, for a person
A call that rang and was not answered must end after its ring time. The server's one maintenance pass does this after the room clean-ups. If LiveKit does not answer and ten clean-ups are due, the pass takes about 20 seconds, and so long the ring stays "live". With one live call per person (#205) both people are then refused every other call.

## Build (`src/app.ts`)
- `expireRingingCalls` leaves the maintenance pass and runs on its own timer, every second, never two at once, with its own error log like the pass (`logging.logger.error`, a fixed word, no details).
- It uses the maintenance pool. Count the connections: the pool's size, what the pass, the notice sweep and the join check may use at the same time, and that this timer cannot starve them or be starved by them. If the pool is too small, STOP and tell me; do not change its size yourself.
- `onClose` clears the timer and waits for a running sweep, as it does for `maintenance`. Nothing may run on a closed pool.
- Look at the order of locks: the ring sweep now runs beside `reconcileAcceptedCalls`, `retryRoomCleanup` and the routes. It takes `FOR UPDATE SKIP LOCKED` on ringing calls and then writes `room_cleanup`. Show by reading, and with one concurrent test, that this cannot deadlock.
- Nothing else moves. No new interval setting; name the number.

## Tests, red first
1. The room clean-up hangs (a held media call): a ring that ran out still expires within about 2 seconds, and both people get `call.expired`; the person called also gets `call.missed`, once.
2. Two sweeps never overlap, also when one takes longer than a second.
3. Closing the server while a sweep runs: it is waited for, and no later one starts.
4. An error in the sweep does not stop the next one, and does not stop the maintenance pass.
Use the existing fakes and harness. No sleeps in tests beyond what `expect.poll` does.

## Limits
Only `src/app.ts`, one new test file, and a comment where one is needed. Not `calls/routes.ts`, no migration, no package. About 150 changed lines; above 250 STOP.
Typecheck and lint beside ONE vitest process: the new file, `backend.test.ts`, `sweep*`, `cleanup-*`, `pr159-*`, every file that uses `lock-sites` or builds the app with `maintenance: true` (grep for it). Then `bash scripts/check.sh`, on its own.
Broken copies: the sweep put back into the pass; no overlap guard; `onClose` does not wait; list the test that fails for each.

**Push once, when all is green, and open NO pull request yet:** GitHub starts no checks at the moment (D-308). Finish with a message to me: head, results, open points.
Never delete files (own scratch only with `agent-scratch-clean`). A command blocked by dcg is reported with its code; a blocked git command is reported and you WAIT. No `git fetch`. Nobody pushes to `main`.
