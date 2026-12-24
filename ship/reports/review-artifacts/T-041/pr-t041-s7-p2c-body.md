T-041 S7 P2b, part 2: one word for every practice join, and the name and times of the call

Stacked on `agent/T-041-s7-p2b-join` (8ebbd614).

## What this brings for users
Nothing yet. Nothing calls `joinPractice`. No switch is changed.

## What changes
- **One word (F-T-041-2151).** After `joinPractice` returned true, the caller gets exactly one of `onConnected` or `onOver(blocked)`, once. `connected`: the room is connected. `over`: this join is finished and never was.
- A join that fails on this phone before the room is connected (no token, room not joined, room lost at once) leaves no call screen. The controller sends the one "End" first, then says `over`.
- The snapshot of a practice call has `practice: { createdAt, endsAt, peerName }`, the times as the server sent them.
- `joinPractice` takes the name; the runtime keeps it until the call screen closes. Without a name the screen says "Someone".
- A practice join is given up 20 s after `joinPractice` (`PRACTICE_JOIN_LIMIT_MS`): one "End", no call screen, `over`. A room that connects later is left and `connected` is not told. Friend calls are not changed.

## Why 20 s
The server ends a call with one person 30 s after the yes, and the join starts later than the yes. **The number must be checked against the joins measured in the phone test (T-039) before practice calls are switched on.**

Without this limit a join could still succeed up to about 35 s, so 20 s gives up some slow joins that succeeded before. These numbers are read from the code and `livekit-client` 2.26.3, not measured.

| Step | Longest it may take and still succeed |
|---|---|
| Audio start and room token together | 10 s (the token's limit, from `joinPractice`; 4 tries) |
| Room signalling | 10 s (`SIGNALING_CONNECT_TIMEOUT_MS`) |
| Media connection | 15 s (the SDK's default) |
| Whole join | 35 s |

An audio start that never returns had no limit at all.

## Ways to `over`
| Way | "End" sent by the controller | Call screen afterwards |
|---|---|---|
| Token refused (403), `call.ended`, a read says ended | no | none |
| 503 four times, no network | yes | none |
| Room not joined, not connected, or lost at once | yes | none |
| Not connected after 20 s | yes | none |
| A read shows another request's call | no | "The call could not be set up." |
| "End call" tapped | yes | ended |
| Block pressed (`blocked` true) | no | ended, so that a failure is said |
| A block from elsewhere (`blocked` true) | no | none |
| Sign-out | no | none |

## Tests and faults
`__tests__/practiceJoin.test.ts` (a row for each way; no way gives two words) and new `__tests__/practiceScreen.test.ts` (name, times, and no profile or friends read at any end). No friend-call test changed.

Deliberate faults, each turned a test red: one for each way to `over` (13); the word said twice; `over` before the "End"; `connected` never or too early; a slot not taken says `over`; a block not told; name not kept; "Your friend" as the fallback; no times; times swapped; a read of the friends at the end.

For the limit, tests with an audio start that never returns, with a connection that lands late, and with a connected call that goes on. Faults, each turned a test red: no limit; a late join let through; no "End" at the limit; the limit left on a connected call; the limit shown as a ring's end.

## Results
- All app tests: 168 of 168 suites, 2402 passed, 10 todo.
- Typecheck, lint and `scripts/check.sh` pass. No backend suite was run.

## Limits
- Nothing was tried against a real server or a phone.

## What P4 and P6 must keep
- Never send an "End" after `over`: any owed one is already sent.
- The word can come before `joinPractice` returns. When it returns false for a call read as ended, `onOver` has been called too.
- With `blocked` true, show no text of your own. The controller hears `block.applied` before later subscribers, so `over` arrives before the runtime sees that event.
- `connected` can be followed by any end of the call; no second word follows.
- One join for each request is the runtime's job.
- `GET /v1/calls/:id` with its repeats, and up to 10 s for the token, must fit into the 30 seconds in which both have to join (D-302).
- The accept has no time limit of its own (F-T-041-2112).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
