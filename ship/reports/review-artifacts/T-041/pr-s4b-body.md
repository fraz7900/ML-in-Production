## T-041 S4b: token and join check decide by the kind of the call

CRITICAL area: `services/backend/src/rooms/**`. Base: #206 (`aa65f224`) plus S4a (`6c88caa0`). Design: `T-041/t041-s4-rooms.md`,
sections 2, 5, 7 and 8 (D-299, D-302, D-340).

### What changes
- New `rooms/eligibility.ts`, `roomDecision(db, services, stage, context)`, used by the token route (twice) and the join check.
  - `friend`: the same facts, read in the same order, handed to the same rule.
  - `practice`: one statement reads every database fact after the last lock wait; `callEligibility` decides.
  - `open`, an unknown kind, or a friend call without its friendship: refused, nothing read.
- A practice refusal answers 403 `not_accepted`, the same body for every reason. The reason goes to the log as a fixed code
  (`HttpError.logCode`).
- `lockCall`'s declared type is `FriendRow | null`; two friend-only users in `calls/routes.ts` now say `friendship!`.
- The S4a writer scan now passes exactly one read, `[ab].email_confirmed_at IS NOT NULL` in `rooms/eligibility.ts`.

Practice calls stay off, and no server code writes `email_confirmed_at`, so every practice token is still refused.

### Friend calls: unchanged
64 cases (43 token requests, 21 join checks) were recorded on `aa65f224`'s sources, twice with identical results, and again after
the change. The records are byte-identical: status, error body, token grant, cache header, join outcome, resulting rows, and every
SQL statement with its values (ids, dates and large numbers masked).

### Tests
`rooms-kind.test.ts` (28): S4b 1 to 5. All 28 failed before the change. Mutants, each turns a test red: practice facts sent as
friend facts; unknown kind allowed; one email (each side); restriction without its end time; binding not checked; facts read
before the lock (token, and join).

### Left open
- A refused practice **join** has no reply, so no log code is written for it; only the token route logs one.
- A practice token after the planned end answers 403 `not_accepted`, but the log says `not_accepted`, not `past_deadline`:
  the route ends the call before the decision. The test asserts only that no token is issued.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
