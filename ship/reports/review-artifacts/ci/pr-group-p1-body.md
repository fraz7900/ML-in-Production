## What this brings for users

Nothing visible yet: starting and accepting calls are still switched off in the app. Practice calls are also off in the database and nothing creates a request, so this group only lays their groundwork.

When friend calls are switched on later, they will differ in small ways: the call screen says when the other person is not in the call, and a room token refused with 403 reads "The call ended." instead of a connection error. Each person can have only one live call, so ringing a friend who is already in one is refused in the same way as a friend who has turned calls off.

## Slices

| Slice | Head | Content |
|---|---|---|
| T-047 S1 | `6923a63b` | Backend tests wait more reliably; 4 test workers and a 15 s default timeout in CI |
| T-047 S2 | `097613cf` | Join-check tests no longer depend on a fast machine |
| #197 (T-041 S2) | `d5ca893a` | Tables for practice calls |
| #205 (T-041 S3a) | `0e6d2018` | One live call per person |
| T-041 S3c | `2dbed28d` | The expiry of unanswered rings gets its own timer |
| #206 (T-041 S3b) | `aa65f224` | Calls know their kind |
| T-041 S4a | `6c88caa0` | Column for the time an email was confirmed |
| T-041 S4b | `b006ea5a` | Room token and join check decide by the kind of the call |
| T-041 S4b2 | `b2f60d12` | Tests: account times stay out of profile and discovery replies |
| T-041 S4e | `5c6cf724` | App: says when the other person is not in the call |
| T-041 S4c | `ec2fb1fe` | Attendance record for practice calls; one log line per refused join of a practice call |
| T-041 S4d | `19377682` | Loop that ends a call with fewer than two people for 30 s |
| T-041 S4d | `caa0299e` | The loop stops first on close and asks nothing at start |

The loop from S4d is off (`CALL_OCCUPANCY_ENABLED` defaults to `false`, and staging and production refuse to turn it on). No new setting is needed.

Known limit of this loop (F-T-041-1081, D-431): if somebody visits for a moment just while the call's room is being made, leaves and comes back later, an empty call ends after about 60 instead of about 33 seconds. The repair comes in a later group and must be in before `CALL_OCCUPANCY_ENABLED` may go on outside tests.

## Merge conflict

One, in `services/backend/src/logging.ts` (S4c with S4d): both sides kept. The list of log codes holds the codes of both, using `CallRefusalReason`.

## Database changes

- `026_talk_requests.sql`: new tables `talk_requests`, `call_kind_switches` (`practice` and `open`, both off), `call_kind_restrictions` and `call_attendance`. `calls` gets `kind` and the columns around it; `friendship_id` and `ring_expires_at` may now be empty.
- `027_one_live_call.sql`: if a person has more than one live call, ends the surplus ones, then forbids a second live call per person. Adds id shape checks for calls that are not friend calls.
- `028_email_confirmed_at.sql`: adds `accounts.email_confirmed_at`, empty for every account.

026 and 027 lock the `calls` table while they run; 026 and 028 also lock `accounts` for a moment. No package or lockfile changes.

## How to go back

Revert the commit this pull request puts on `main`, in a new pull request. The database stays upgraded: migrations only move forward, and the older server ignores applied files that it does not have. It writes friend calls as before. The one-live-call rule stays, and the older server answers `409 conflict` to a ring that would break it. Calls that 027 ended stay ended. This was tried on a local test database with three friend calls in it: 026 to 028 were applied, then the server of `50b8f35e` ran on the result. Reading, ringing, accepting, room tokens, ending and expiry worked, and the new server started again afterwards.

## Checked locally

GitHub's checks have not run on this branch.

- Backend suite: 1791 passed, 10 skipped (149 files passed, 1 skipped)
- Shared tests: 364 passed
- Mobile suite: 1611 passed, 10 todo, 121 suites
- Typecheck and lint: passed
- `npm run test:e2e`: passed (8 script tests, 23 checks)
- `scripts/check.sh` (offline): passed (69 tests, then 83 passed and 1 skipped)

No Android build and no test on a phone was made from this branch.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
