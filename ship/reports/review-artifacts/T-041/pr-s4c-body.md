## T-041 S4c: who was in a practice call, and for how long

CRITICAL area: `services/backend/src/rooms/**`. Base: S4b (`b006ea5a`). Design: `T-041/t041-s4-rooms.md`, sections 3, 5, 7
and 8 (D-299). No migration: the table `call_attendance` is from 026. Head: `554886fd` (`9f2c7388` and, for fix pass 1,
`fcfd950d` hold the failing tests).

### Fix pass 1 (Opus review of `de34b581`)
- **F-T-041-901:** the row is written with its own limits (lock 250 ms, statement 500 ms) inside the savepoint. Before the
  release the decision's own limits are put back by hand, because a release keeps what was set inside; a roll-back restores
  them itself. A wait for the account row or for the table now costs the row, not the person.
- **904:** the leave has the same limits, so waiting leaves do not fill the pool that the joins use.
- **905:** the closing pass also runs after an earlier maintenance step failed.
- **909, 910:** the two missing tests of the memory; the two log lines are explained in the README and `docs/join-check.md`,
  which also names LiveKit's one queue per room (D-354).

### What changes
- An **allowed join** of a practice call opens one row, in the decision's transaction, under a savepoint. A row that cannot
  be written leaves the join allowed and logs `attendance_unwritten`.
- **`participant_left`** closes the row of that call, room and connection, once. The time is the database clock, never after
  the call's end. It never removes anybody and never goes to the inbox.
- The **maintenance pass** ends with: rows still open 60 s after the call's end get the end as leaving time, source
  `unknown`, which never counts.
- **One `join_refused` line per refused connection** (F-T-041-741 to 743), whether the webhook's event or the sweep decides
  first, after the commit. The room and participant SIDs already logged are remembered in memory only (at most 1,000, the
  oldest go first). After a restart a second line is possible; a removal that nothing ever decides gets no reason.

### A leave is answered 204 also when the database fails
The design says 503, so that LiveKit tries again. LiveKit v1.14.1 keeps one queue per room and retries inside it (after 1,
2, 4 and 8 s), and drops an event that waited more than 30 s (`livekit/protocol`, `webhook/resource_url_notifier.go` and
`resource_queue.go`; read in the source, not measured on a running server). A 503 on a leave would therefore hold the joins
of that room, and two of them in a row would leave a join unchecked. So a leave that cannot be written is lost: it logs
`attendance_unwritten`, and the row ends as `unknown`.

### Friend calls
No rows. The one difference: a friend's `participant_left` now runs one `UPDATE` that matches nothing (a leave does not say
what kind of call it is), so when the database fails, a friend's leave can also log `attendance_unwritten`. The 64 recorded
token and join cases are byte-identical to `aa65f224`.

### Limits, stated
- The end of the call is read without a lock, so a leave that races the hang-up can be a few milliseconds after it. Whoever
  reads the times later (S6) must cap them at `calls.ended_at`.
- A leave that arrives before its join finds nothing; that row ends as `unknown`.
- A row that is still open means "does not count", never "still talking" (S6).
- A join that has less time left than the row's short limits when the row has to wait can still be refused as before (503
  and removal).

### What the table holds about a person, and for how long
For each connection to a practice call: the account id, the call id (and with it the other person), LiveKit's room and
connection ids, when the person joined, when they left, and how that time was learned. So it says who was in a practice call
with whom, when and for how long. **Nothing deletes these rows.** How long they are kept is to be decided before practice
calls are switched on. Practice calls are off, so the table is empty.

### Tests
`attendance.test.ts` (16, through the app's webhook listener) and 7 more in `rooms-kind.test.ts`. 28 planted faults, each
turns a test red. At `554886fd`: typecheck, lint and `scripts/check.sh` pass; the suites for rooms, join, webhook,
admission, calls, lock sites, privacy and attendance pass (767 tests, 7 skipped). The whole backend suite was last run at
`de34b581`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
