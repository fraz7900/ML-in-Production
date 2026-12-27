# T-051 outside-test rehearsal · 2026-12-27

**PASS** for the three README edits at `c8700cfa3f1a43a9362da881e7c49b23feca7756` against `42202323eef972623cd174e1160cc80ff4c65b99`. The server supported four invited users on the normal app paths in this short run. The separate requirement that no response suggest a call failed for the incoming `voice_later` prompt. See F-T-051-701.

## Reproduce in order

Use an isolated test machine with Node 24 (here 24.21.0, npm 11.19.0), Linux util-linux `script`, `stty`, installed workspaces matching the lock, PostgreSQL and Redis running on loopback. The driver targets only a throwaway cluster with the repo's local Compose role and password, an unused database name `yaarian_dress_test`, and an empty, exclusively reserved Redis DB 9. It uses the PostgreSQL maintenance database `postgres` solely for CREATE and DROP DATABASE. On a rented test host keep both services private, supply its own test role and password via a protected local setting in place of the Compose lookup in run.cjs lines 6–8, and use the same dedicated database names and ports. Never deploy the development password. No tester data. No seed.

Copy only `run.cjs` and `verify.cjs` to a fresh `data/dress/` in the review worktree before replay. Keep the captured evidence elsewhere since a replay rewrites the logs. Do not copy `server.env`. It contains local secrets. Commands from the repo root, with the head already available locally, follow.

```sh
git switch --detach c8700cfa3f1a43a9362da881e7c49b23feca7756
git rev-parse HEAD
git diff 42202323eef972623cd174e1160cc80ff4c65b99...HEAD
mkdir -m 700 data/dress
# Place the two scripts in that new directory here.
node data/dress/verify.cjs --deps
cd projects/yaarian
npm run build:shared
npm run build -w @yaarian/backend
test ! -e src/staff/main.ts && test ! -e dist/staff/main.js && test ! -e dist/safety/erase/main.js
test -f services/backend/dist/index.js && test -f services/backend/dist/staff/main.js && test -f services/backend/dist/safety/erase/main.js
cd ../..
node data/dress/run.cjs
node data/dress/verify.cjs
```

Stop on any unexpected failure. The dependency check compares installed versions and installation-lock integrity entries with the committed lock, skipping absent optional packages (98 here). The last command checks saved observations and exercises two isolated stubs. It also feeds D's real pending response to the app's inbox view model using the installed TypeScript loader. Look for `F-T-051-701 reproduced` even with a zero exit. An existing untracked `projects/yaarian/scripts/zz-debug.test.ts` was left alone.

## What the driver does

1. Reads only the README's first-outside-test block, fills its placeholders, generates three random values, selects Redis `/9`, and adds `PORT=26751` and `LIVEKIT_WEBHOOK_PORT=26752` for isolation. Writes mode 0600 `server.env` inside scratch. No other feature changes. Checks DB 9 is empty before creation and again before server use. Runs `CREATE DATABASE yaarian_dress_test` and checks the initial public tables. Both clients are from the installed workspace.
2. Uses Node's env parser and runs the compiled commands below from `projects/yaarian/services/backend`. These are the manual equivalents for separate terminals with the same fresh environment. Do not start another server alongside the driver.

```sh
cd projects/yaarian/services/backend
node --env-file=../../../../data/dress/server.env dist/index.js
# Beside the running server, from the same directory
curl -fsS http://127.0.0.1:26751/readyz
curl -fsS http://127.0.0.1:26751/healthz
node --env-file=../../../../data/dress/server.env dist/safety/erase/main.js check
STAFF_NAME=s1 node --env-file=../../../../data/dress/server.env dist/staff/main.js
```

The actual launch uses the workspace start script's Node entry directly to retain the child PID. Forty-one migration files ran automatically through 042, with no separate migrate command. Both probes returned 200. The staff PTY was 160 columns by 60 rows. No staff user account was supplied, so the protection-off message was expected. Choose 3, no, new, record the code once, press Enter. Repeat for five plain codes including a spare for the fresh registration after deletion. The spare was issued before anyone registered. No linked-code recovery was tested.

3. For exact bodies and order see `run.cjs` functions api, reg, pair, message, report, calls, bar and rehearse. Use `Client-Version: 0.1.0` even on registration, a canonical compact invitation in the header, the shared body with clientVersion too, and the bearer header after registration. Each phone is a random UUIDv4. The script uses synthetic terms and handles. WebSocket protocols are yaarian.v1 and the current session token. Secrets stay out of the trace.
4. A is Amber, B Blue, C Cyan then Mint, D Dusk. Missing, wrong and spent codes each returned 403 invitation_required. A good code returned 201. D replaced an unused registration without another code. C had saved a profile and got 409 with Existing-Account, then 201 with Close-Account. Both old sessions got 401. Profile creation, discovery and profile read worked. Link, email address and telephone bios each returned 400. A asked B `ask_tea`, B accepted and both saw the opener. C sent D `voice_later`, D read and declined it. The sender picker hides that option but the recipient view model prints “Up for a voice chat once we're friends?”
5. A and B saw both directions over WebSocket. B disconnected, missed “Walnut tea” live, reconnected and recovered it by REST. After five messages each, consent worked both ways, including v2 confirmation, and both sockets reported mutual consent as the README allows. Personal settings still say receiveCalls=true. The server refused creation with 409 conflict. Practice returned practice_off even with requestsOn=true and creation got 409. There were zero calls and zero talk requests. Reads, actions and token requests against well-formed absent IDs gave 404. The practice list returned 200 empty and v3 was unmounted. No call or token was created.
6. B blocked C after exchanging a prompt and starting chat. C got 404 on profile and sending. B reported A's message, A reported D's profile. In staff menu 1 select the profile number, then e / empty, s / 2 / suspend. Back twice, 2 / 1 / lift. Repeat from the profile with x / 2 / ban and lift again. Close the profile report with c / 4 / sentence / close. Read the chat report. The cleared bio vanished on REST with no socket notice, and its report copy stayed. Suspension and ban each closed D's socket with 1008 and gave 403 suspended. Status distinguished the two and showed harassment. Lifts restored the same session. See trace.log lines 136–553.
7. A deleted the account. The server returned an eraseBy thirty days ahead, closed A's socket with 1008 and refused the old session with 401. B's socket stayed open, no deletion event appeared, REST listed no friendship and returned 404 on profile and history. Staff saw the closed account and evidence, with no current handle or bio. A needed another code on the same install and registered as Aspen. Old friendships stayed gone. Aspen and D started a separate live chat.
8. After an initial clean check, the only artificial age change was the parameterized statement below with the original A account ID, once, on the dedicated database. It simulates elapsed time for the job only. The synthetic close date therefore predates the synthetic messages. No machine clock, erase line or worker timer was changed.

```sql
UPDATE accounts SET closed_at=now()-interval '49 hours' WHERE id=$1 AND status='closed';
```

The next check read due=1 late=0 oldest_hours=49.0. At the first minute tick the job removed ten messages, cleared all four opener columns and marked the chat erased. The next check read due=0 late=0. The recently blocked chat and the open chat each kept one message and their opener. SQL and the staff report both retained the reported message. See trace.log lines 613 onward. README 84 and 175 match this healthy run. The lower bound is in src/safety/erase/ended.ts lines 34–36. The upper time is an operating target subject to uptime, clock and database health. For README 449, verify.cjs makes the compiled erase loop's UPDATE erase_line throw on a stub, verifies the attempted update and rollback and checks that the real logger writes exactly `{"error":"erase_failed"}`. Clock refusal is a different path in loop.ts lines 98–108.
9. With four sockets open, sent SIGTERM to the server PID. Exit 0 in 29 ms. Started again on the same database. All four profiles returned 200 with the saved sessions, all sockets reopened, history survived and both live participants received a new message. The second stop exited 0 in 24 ms. All 108 stdout/stderr lines were read. Two commit markers and 106 request lines, only fixed codes for expected refusals. The log uses kind_disabled for the practice_off response. No identifying value, text, code, credential, IP or unexplained warning appeared.
10. With staff and server stopped, the driver disconnects SQL and runs `DROP DATABASE yaarian_dress_test` only after its own CREATE succeeded. It deletes only matching Redis rate keys by exact name derived from this run's generated installs, accounts and registration counter. 26 removed, zero remaining. No container changes.

## Where the README needed interpretation

- Lines 3–13 and 163–186 mix local development and staging instructions. I got the local role from infra/docker-compose.yml and used pg because no psql or redis-cli was installed. Supply an already running private cluster, a new empty database and a time-synced clock. The test helper database and development seed do not belong in this run. Readiness follows startup migrations. The sample needs a loader or exported variables. The Node entry comes from services/backend/package.json. The webhook listener also needs its own free port even without LiveKit. Redis DB selection follows src/app.ts and ioredis. This run used the URL suffix /9.
- Lines 66–68, 426 and 452 require connecting the staff menu, the header format, the working directory and both built commands. The invitation header conversion came from packages/shared/src/access.ts and src/auth/invitations.ts. The terminal prints groups with spaces. Use the ungrouped version over raw HTTP. The sign-in and version headers are described separately around lines 198 and 230.
- I used packages/shared/src/{auth,profiles,bio,friends,chat,safety,calls,talk,consent,common}.ts for the omitted JSON field names, ID shapes, catalog filters, question IDs, error cases and report categories. The profile table contradicts line 436. The practice and v2 paths came from src/talk/{reads,routes}.ts and src/consent/routes.ts. Account status is described in prose at line 416. At line 76 the status examples assume an existing call. Consent alone gives no server availability signal.
- For a repeatable timing check I needed the permanent-end expression in src/safety/erase/ended.ts, the opener column names in migration 040 and the one-minute first tick in loop.ts. The manual SQL ageing is rehearsal-only. The normal operator just runs check while the server runs.

## Limits

Short local run with four synthetic clients. No week-long soak, physical phone, container image, external host, front door, push provider, LiveKit media, payment flow, full CI or full test suites. No existing live call was seeded for acceptance or token checks. The disconnect used a client close. The clock did not actually run for 48–72 hours. The log failure check used a stub separately from the healthy run. No source or tracked edits. Keep the scratch private and omit server.env from the evidence copy.
