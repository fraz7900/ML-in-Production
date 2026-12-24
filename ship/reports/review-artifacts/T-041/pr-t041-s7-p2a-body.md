T-041 S7 P2a: the app can read a practice call

## What this brings for users
Nothing yet. Nothing is shown and nothing is joined: the new code is not used by any screen or by the call controller.

## What changes
- `calls/callApi.ts`: `createPracticeCallApi` with `accept`, `get` and `end`, each with `Call-View: 2`. It has its own schema (`TalkCallView`), not a union with the friend's view, so unknown fields are dropped (D-260). A reply about another request (accept) or another call (read, end) is refused as unreadable. The room token needs no new method.
- `calls/callEvidence.ts`: `friendshipId` may be null, an identity may carry a `requestId`, and `matchesPracticeIdentity` compares it.
- `calls/callReads.ts`: the view's type is a parameter, `CallView` by default. No change of behaviour.
- `calls/callTypes.ts` is unchanged: the snapshot's `friendshipId` was already nullable.
- The friend-call adapter and `CallController` are unchanged.

## Tests
New `__tests__/practiceCallApi.test.ts`. `__tests__/unknownFields.test.ts` also covers the three new replies. No friend-call test changed.

Deliberate faults, each turned a test red: header not sent on accept, on end; a union of both views; request of an accept not compared; call of a read, of an end, not compared; missing marker read as false; identity ignores the request; friend identity ignores the friendship.

## Results
- All app tests: 166 of 166 suites, 2338 passed, 10 todo.
- Typecheck, lint and `scripts/check.sh` pass. No backend suite was run.

## Limits
- Nothing was tried against a real server or a phone.
- `get` and `end` compare the call id only; the request id is compared by `matchesPracticeIdentity`, which P2b has to call.
- `CallReads` with a practice view is checked by the type checker only; P2b is its first user.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
