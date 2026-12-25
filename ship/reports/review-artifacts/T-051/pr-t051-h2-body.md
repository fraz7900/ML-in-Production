## T-051 H2: `/readyz`, an honest "ready?"

Stacked on H1.

**What this brings for users:** nothing yet. A machine that runs the backend can tell whether it can serve.

**Changes**
- `GET /readyz` answers 200 only when the migrations are done and Postgres and Redis both answer within 1 s. Otherwise it answers 503 `{"error":"not_ready"}`. `/healthz` is unchanged.
- The 1 s limit is far above a healthy answer on one machine and below the time people's own requests wait for Redis or a database connection.
- It uses one database connection of its own, asks at most one question at a time and keeps a result for 1 s.
- The log gets `not_ready` when the answer turns bad and `ready_again` when it turns good, and nothing for a good look.
- The README says that `/readyz` is for the machine itself and is never passed on by the front door.

**Tests** (`services/backend/src/ready.test.ts`)
- 503 with the fixed word on an app that has not run the migrations.
- Postgres and Redis each stall and come back: 200, 503, 200, with one log line per change.
- The answer is "no" at the 1 s limit, and nothing is asked again while a check hangs.
- A result is kept for 1 s and only changes are reported.
- One Postgres connection is kept between looks.

**Results** (run on the top of the stack of three)
- Full backend suite: 158 files and 1926 tests passed, 1 file and 10 tests skipped.
- Typecheck, lint, `check.sh`, `test:e2e`: passed.

**Limits**
- The server listens on `127.0.0.1` only.
- While migrations run at the start the server does not listen yet, so there is no answer at all.
- The log lines follow what callers see: with no caller, no change is logged.
- That the front door does not pass `/readyz` on is documented, not enforced: there is no front door yet.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
