# T-052 E6 T2: the server stops knowing an old friend call of an ended pair

Stacked on T1 (base `09bc5e81`). CRITICAL: `calls/**`, `rooms/**`, `safety/**`.

## Why

Slice S5 will erase the friend calls of pairs that ended more than 48 hours ago. The server stops knowing such a call
before anything is erased: first by the erase line, later because the row is gone. Both give the same 404.

## What changes

- `callKnownSql` in `safety/erase/ended.ts` states the rule once. A call is known to a viewer if it is not a friend
  call, or their pair is open for them, or the pair ended at or after `erase_line`. The other person is the party who is
  not the viewer, so the viewer's own suspension does not count. A missing line row means an ended pair is not known.
- `GET /v1/calls/:callId`, `POST /v1/calls/:callId/actions` and `POST /v1/calls/:callId/token` answer 404 `not_found`
  for an unknown call, the same status, body and headers as for an id that never existed. Each decides by a plain read,
  before any pair key, row lock, LiveKit request or write. In the token door it also comes before the expiry check.
- 401, 400 and 429 are still answered first. A suspended viewer still gets 403 from the session gate.

## What does not change

Practice and open calls; friend calls of open pairs or of pairs ended less than 48 hours before; reports; the staff
screen; the sweeps, the webhook and room clean-up. A clean-up that is still pending goes on as before: only the person's
own answer changes from 503 to 404 after the line.

## One changed expectation

`safety/erase/f7-story.test.ts`, "F7 case 8: blocking stops tokens for a previously accepted call": 49 hours after a
block the token door now answers 404 `not_found` instead of 403. The assertion checks the whole reply.

## Tests

`src/t2-old-calls.test.ts` (22 tests). The red commit came first (17 of its 21 tests failed on the base). At this head
the whole server suite passed (3,677 passed, 10 skipped), as did typecheck and lint.
The "viewer's own suspension" test asks the SQL rule directly, because the session gate hides that case from the routes.

## Size

333 added lines: 24 of source and 309 of tests. That is above the slice's limit of 250; accepted by the orchestrator, because nearly all of it is tests.

## Known, not repaired here

F-T-052-1280 (MINOR): the token door answers an old call about a millisecond later than an unknown id, because it asks the database twice. It tells nothing while no call is erased; slice S5, which begins to erase calls, brings both answers to one read first.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
