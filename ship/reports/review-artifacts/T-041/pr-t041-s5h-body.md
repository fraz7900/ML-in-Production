# T-041 S5h (server): a block that is stored answers 204

Branch `agent/T-041-s5h-block-answer`, from `4326f222`. Calls are switched off.

## For users
A person who blocks somebody during a call is told "Blocked." also when the call's room is not closed yet (D-472). Before, the app had to say "We don't know if this person is blocked."

## What hung on the 503
- **App:** only the "We don't know…" line.
- **Scripts:** `scripts/e2e-consent-call.ts` already requires 204 from a block.
- **Alerts:** `room_cleanup_stuck` comes from the clean-up itself, not from the reply. The request's log line no longer carries `internal` for this case.
- **Order:** `block.applied` and the call's end event were queued before the answer, and still are.
- **Waiting:** the request waited for the first try to close the room, and still does.
- **Tests:** expectations of 503 from a block in `backend.test.ts` and `calls-end-races.test.ts`.

## The change
- The check after the commit that answered 503 is gone.
- A first try that throws after the commit (for example, the database) no longer fails the request. It logs the new fixed code `block_room_close_failed`, at most once a minute.
- **The request still waits for the first try.** The try starts right after the commit whether or not the answer waits, so waiting does not lengthen the sound, and a 204 in the ordinary case still means the room is closed.
- Unchanged: the clean-up, its retries and alerts, a block that is not stored, a repeat, hanging up (D-444), everything the blocked person receives.
- README updated: a 204 for a block does not say that the room is gone.

## Tests
`t041-s5h-block-answer.test.ts`, 6 tests. Each fault below turns at least one of them red (`--fsModuleCache=false`):

| Planted fault | Red tests |
|---|---|
| the old 503 back | 5 |
| failed try not caught | 1 |
| every failure swallowed, also an unstored block | 1 |
| no log line | 1 |
| answer does not wait | 3 |
| room not tried at once | 5 |
| `block.applied` not sent | 1 |

The block that "could not be stored" is forced with a database trigger, so it answers 500.

## Results
- Full backend suite: 167 files passed, 1 skipped; 2141 tests passed, 10 skipped.
- `npm run test:e2e`, typecheck, lint and `bash scripts/check.sh` pass.

## Limits
- The wait is as long as before when LiveKit is slow or silent.
- 153 lines added, 29 removed (118 of the added in the new test file): above the brief's 150.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
