## T-041 S4c: who was in a practice call, and for how long

CRITICAL area: `services/backend/src/rooms/**`. Base: S4b (`b006ea5a`). Design: `T-041/t041-s4-rooms.md`, sections 3, 5, 7
and 8 (D-299). No migration: the table `call_attendance` is from 026. Head: `ec2fb1fe`.

### What changes
- An **allowed join** of a practice call opens one row, in the decision's transaction, under a savepoint. A row that cannot
  be written leaves the join allowed and logs `attendance_unwritten`.
- **The person comes before the record.** The row has its own limits inside the savepoint (lock 250 ms, statement 500 ms);
  before the release the decision's own limits are put back by hand, because a release keeps what was set inside (a
  roll-back restores them). A join with less than 1,000 ms of its own time left writes no row at all.
- **`participant_left`** closes the row of that call, room and connection, once, with the same short limits. The time is the
  database clock, never after the call's end. It never removes anybody and never goes to the inbox.
- The **maintenance pass** ends with: rows still open 60 s after the call's end get the end as leaving time, source
  `unknown`, which never counts. It has the same short limits, takes at most 200 rows a pass, and runs also after an
  earlier step failed.
- **One `join_refused` line per refused connection**, whether the webhook's event or the sweep decides first, after the
  commit. The room and participant SIDs already logged are remembered in memory only (at most 1,000, the oldest go first).
  After a restart a second line is possible; a removal that nothing ever decides gets no reason.
- The README and `docs/join-check.md` explain both log codes and name LiveKit's one queue per room (D-354).

### A leave is answered 204 also when the database fails
The design says 503, so that LiveKit tries again. LiveKit v1.14.1 keeps one queue per room and retries inside it (after 1,
2, 4 and 8 s), and drops an event that waited more than 30 s (`livekit/protocol`, `webhook/resource_url_notifier.go` and
`resource_queue.go`; read in the source, not measured on a running server). A 503 on a leave would therefore hold the joins
of that room, and two of them in a row would leave a join unchecked. So a leave that cannot be written is lost: it logs
`attendance_unwritten`, and the row ends as `unknown`.

### Friend calls
No rows. The differences: a friend's `participant_left` now runs one `UPDATE` that matches nothing (a leave does not say
what kind of call it is), so when the database fails, a friend's leave can also log `attendance_unwritten`; and the
maintenance pass has the closing step, which gives up a locked table after 250 ms so that friends' rings still end in time.
The 64 recorded token and join cases are byte-identical to `aa65f224`.

### Limits, stated
- The end of the call is read without a lock, so a leave that races the hang-up can be a few milliseconds after it. Whoever
  reads the times later (S6) must cap them at `calls.ended_at`.
- A leave that arrives before its join finds nothing; that row ends as `unknown`.
- A row that is still open means "does not count", never "still talking" (S6).
- A join budget (`JOIN_CHECK_LOCK_WAIT_MS`, default 5,000) set below 1,000 ms writes no rows at all.
- Accepted for M1: about 70 leaves at the same moment while the table is locked can still cost a friend's join its check.

### What the table holds about a person, and for how long
For each connection to a practice call: the account id, the call id (and with it the other person), LiveKit's room and
connection ids, when the person joined, when they left, and how that time was learned. So it says who was in a practice call
with whom, when and for how long. **Nothing deletes these rows.** How long they are kept is to be decided before practice
calls are switched on. Practice calls are off, so the table is empty.

### Tests
`attendance.test.ts` (25, through the app's webhook listener) and 7 more in `rooms-kind.test.ts`. 34 planted faults, each
turns a test red. Typecheck and lint pass; the attendance, rooms, join, webhook, sweep, lock-site and scan suites pass (773
tests, 7 skipped); `scripts/check.sh` passed at `6f250a73`, after which one test was added. The friend-call record is
byte-identical to the base; between runs, also at `554886fd`, the order in which two clean-ups that run at once send their
first statements can differ. The whole backend suite was last run at `de34b581`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
