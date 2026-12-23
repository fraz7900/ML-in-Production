## T-041 S4b: token and join check decide by the kind of the call

CRITICAL area: `services/backend/src/rooms/**`. Base: #206 (`aa65f224`) plus S4a (`6c88caa0`). Design: `T-041/t041-s4-rooms.md`,
sections 2, 5, 7 and 8 (D-299, D-302, D-340). Head: `b006ea5a`.

### What changes
- New `rooms/eligibility.ts`, `roomDecision(db, services, stage, context)`, used by the token route (twice) and the join check.
  - `friend`: the same facts, read in the same order, handed to the same rule.
  - `practice`: one statement reads every database fact after the last lock wait; `callEligibility` decides.
  - `open`, an unknown kind, or a friend call without its friendship: refused, nothing read.
- A practice token refusal answers 403 `not_accepted`, the same body for every reason. The reason goes to the log as a fixed
  code (`HttpError.logCode`).
- An **ended** practice call is refused from the plain read, whatever ended it. Hang-up, block, a planned end that passed, and
  an already ended call whose other person was then suspended, restricted or lost the email time, run the same statements, take
  no lock and ask LiveKit nothing, for the caller and for both sessions of the callee. The log code is `not_accepted`.
- A refused practice **join** logs `join_refused` with a second fixed field `reason` (a code of the contract), once, after the
  commit. A removal tried again, or found again by the sweep, is not logged again. Friend calls log nothing new.
- `lockCall`'s declared type is `FriendRow | null`; two friend-only users in `calls/routes.ts` now say `friendship!`.
- The S4a writer scan passes exactly one expression, once:
  `a.email_confirmed_at IS NOT NULL AND b.email_confirmed_at IS NOT NULL AS emails_confirmed` in `rooms/eligibility.ts`.

Practice calls stay off, and no server code writes `email_confirmed_at`, so every practice token is still refused.

### Friend calls: unchanged
64 cases (43 token requests, 21 join checks) were recorded on `aa65f224`'s sources, twice with identical results, and again after
the fix pass. The records are byte-identical: status, error body, token grant, cache header, join outcome, resulting rows, and
every SQL statement with its values (ids, dates and large numbers masked).

### Tests
- `rooms-kind.test.ts` (43): S4b 1 to 8. The refusal tests compare the list of statements and whether the request waited on a
  held call row, not milliseconds.
- Fix pass 1: the failing tests are commit `5e41bfb6`, the fix is `b006ea5a`.
- Planted faults against the fixed code: 26 run, 21 turn a test red. The 5 that survive are doubled guards: a missing planned end
  is also refused by the table; the session check under the lock (3 variants) and the session fact of the rule repeat the plain
  read, which sees a changed session first because the probe snapshot holds it.
- Typecheck, lint and `scripts/check.sh` pass. The room, join, webhook, admission, privacy, scan, lock-site, accept-marker and
  calls-kind suites: 744 passed, 7 skipped.

### Seen, not changed
- A **running** practice call is refused for every reason about the other person along one path, without a lock. It runs two
  statements more than the refusal of an ended call; the caller can see that state anyway.
- On `main`, **friend** calls do tell a block from a hang-up. After a block the token route answers 403 `not_friends` from the
  plain read; after a hang-up it answers 403 `not_accepted` under the locks. The app shows the same text for both.

🤖 Generated with [Claude Code](https://claude.com/claude-code)


## Before the merge (orchestrator)
- Head b006ea5a: fresh Opus PASS and fresh Astra PASS (two rounds, one fix pass). S4b2 at b2f60d12: the same.
- Correction (F-T-041-744): the first request after the planned end takes the locks, because it ends the call; it does so in the same way for every reason. Every later one is refused from the plain read.
- Open and MINOR, closed in the next slice (S4c, same file): 741 (a refusal can be logged twice when the sweep decides first), 742 (not logged when the first check fails and the sweep decides later), 743 (no test holds that the line is written after the commit).
