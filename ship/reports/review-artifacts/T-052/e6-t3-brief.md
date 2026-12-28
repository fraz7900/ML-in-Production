# T-052 E6 part 2, slice T3: a room whose call is gone

**Goal.** S5 will later delete old friend calls. A LiveKit room could then still be open, or a stored event could still wait, for a call that no longer has a row. Today such a room is "none of our business": `attempt()` in `rooms/join-check.ts` marks the event done and answers "ignored", and `inScopeRooms()` in `rooms/sweep.ts` leaves the room out. After T3 the server closes it. **T3 deletes no call; `ERASING=all` stays refused.**

Branch `agent/T-052-t3-room-without-call`, made with `git switch -c` from T1's head `8db07ae89f347a52a39a858c05a3db571eba9e9b`. One critical area: `rooms/**`. About 300 lines; past 380 stop and tell me the cut.
Read: `e6-design.md` section 5, "A room whose call is gone (360)"; the finding itself in `astra-e6/t052-e6-design-astra-r1.json` (F-T-052-360) and `astra-e6r2/traces.md`; D-001, D-004, D-154, D-188, D-422 in `ship/decisions.md`; backend README on room cleanup.

## Rules
1. **Three cases, told apart by ONE statement** (call and `call_refs` in one snapshot, never two reads):
   - the call has a row: exactly as today;
   - no call, but the id is in `call_refs`: it was ours, the call is over and erased: **the room must go**;
   - neither: not ours, ignored as today (D-188), whatever the room scope is.
2. **Somebody joins such a room** (`participant_joined`): refused and removed on the way that exists (target in memory, the same retries, the same failing closed). No new word in the log that tells of a person; a fixed code only if one is needed.
3. **`room_started` for such a room:** the room is closed by its name, absence confirmed by a probe. **The inbox row stays pending until LiveKit no longer has the room,** also over a restart; the attempts pause as the others do and never end by a clock (D-001). No row in `room_cleanup`: its key needs a call. Say in your read-back how the pending row is taken up again (`retryInbox`), how often, and what happens to a hundred of them.
4. **The sweep** takes rooms of the second case too: a room that LiveKit still has without any event is found and closed. Names that occur twice stay untouched, as today.
5. **Closing by name is safe only because the id is never given again.** Show that: ids are random, `call_refs` keeps them for ever, a room for that id can never belong to a live call. Between the reading and the closing no call with this id can appear; if you find a way, stop and tell me.
6. **No waiting:** no pair key and no call row lock for a call that has no row; nothing else waits while LiveKit is asked (no database lock over a request to LiveKit, except on the inbox row itself if it is needed; say which).
7. **Between the first read and the decision the call can go** (S5 deletes it): `if (!parties) throw new JoinCheckError()` today fails closed. Decide with a reason whether it then counts as case 2 at once or in the next attempt; never "ignored", never "allowed".
8. The other readers of the inbox and of rooms (`occupancy.ts`, `attendance.ts`, `media.ts`, `routes.ts`): go through each and say in one line why a missing call does no harm there. Change only what needs it.

## Tests (red first, in a commit of their own)
The call is deleted by SQL in the order S5 will use (`room_cleanup`, `room_provisioning`, `call_participants`, `calls`); `call_refs` stays. On the real webhook and sweep with the test's LiveKit double: a join to such a room is removed; `room_started` closes it; LiveKit does not answer, or keeps the room: the row stays pending, the next attempt closes it, a new start of the server too; a room without an event is found by the sweep; an unknown name stays untouched in both scopes; a name that occurs twice; the call goes between the first read and the decision; two servers work on the same room at once.
One test against the real LiveKit container, as the existing ones do it, if there is such a harness; if not, say so.
Faults to plant: the look into `call_refs` left out (webhook; sweep); two statements instead of one; the row marked done before absence is confirmed; closing a name that is not in `call_refs`.

## Work
As in `e6-s1-t1-brief.md`, "Both", with: scratch `data/t052-t3/`, database `yaarian_t052t3_test`; Vitest from `services/backend`; checks: `src/rooms/**`, `src/calls/**`, webhook, sweep, occupancy, `src/safety/**`, `src/lock-sites*.test.ts`, typecheck, lint. No change in `packages/shared`, no package, no migration (if an index is missing, name it). README: one sentence where today's text becomes untrue. No heredoc, no `sed`/`perl` edits, no `rm`/`mv`, never `npx`; `git push origin <branch>` without `-u`.

T1 is in review. If it needs a repair, I call you: you then commit what you have here and go back to T1's branch first.

**First** a read-back in five lines (goal; larger feature; what you must not touch; what depends on it; what you do not know) and in at most 12 lines the places you will change, the answers asked for in 3, 5, 6 and 7, and what is unclear, with your recommendation. Then stop and wait for my go.
