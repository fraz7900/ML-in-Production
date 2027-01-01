# Yaarian Milestone 1 backend

From `projects/yaarian`:

```sh
docker compose -f infra/docker-compose.yml up -d --wait
npm run build:shared
DEPLOY_ENV=development npm run seed:m1
DEPLOY_ENV=development npm run dev -w @yaarian/backend
npm run typecheck && npm run lint && npm run test:m1
```

The server applies the SQL migrations on startup. The seed command adds 32 pseudonymous, discovery-only accounts and can be run again. Set `DEPLOY_ENV` to `development`, `test`, `staging`, or `production`. The executable never infers a deployment: omitting `DEPLOY_ENV` stops startup with `deploy_env_required`, whatever `NODE_ENV` says. Staging and production require explicit service configuration and a `wss://` LiveKit origin with a DNS hostname. Development and test also allow loopback `ws://`, including the Compose default `ws://localhost:7880`. Tests use their own schemas inside `yaarian_t009_test` and separate Redis key prefixes. `YAARIAN_TEST_DATABASE` (`yaarian_`, then small letters, digits or underscores, ending in `_test`, and holding none of `live`, `prod` and `staging`) names another database, made if it is missing: every agent and every worktree may use its own name, and drops only its own. Set `YAARIAN_DB_TESTS=0` to skip suites that require the Compose services.

The app's database connections start with `-c jit=off`: every query here is short, and PostgreSQL spent longer compiling the discovery list than running it (D-400). A `DATABASE_URL` with its own `options` replaces this one, so it must carry `-c jit=off` itself; `PGOPTIONS` does not reach these connections. A connection pooler in front of the database may refuse the start option: then put an empty `options=` in the URL, which sends none, and set `jit = off` on the role or the database.

Each migration file runs in its own transaction, in number order. A file whose name is not `NNN_lower_case_words.sql` (dot-files included), or two files with the same number, stop startup before the database is touched. If a file fails, the files before it stay applied, the failing one is rolled back whole and later ones are not tried. Starting again continues from the failed file.

Startup prints only `startup_failed` (the seed command prints `seed_failed`) and names no file. To find a bad migration, run from `services/backend`:

- A refused name: `ls -A migrations | grep -vE '^[0-9]{3}_[a-z_]+\.sql$'`
- A duplicate number: `ls migrations | cut -c1-3 | uniq -d`
- A file that failed: it is the first file in `migrations/` that is not in `SELECT filename FROM schema_migrations` (if that table does not exist, it is the first file). The cause is in the Postgres log.

When you upgrade a database that is below migration 022, stop the old server before you start the new one or run `npm run seed:m1`, which applies the same migrations. If the old process is still serving, the upgrade can deadlock: the server then exits with `startup_failed` (the seed command prints `seed_failed`) and part of the upgrade may already be applied. Once the old process is stopped, it is safe to start again, with one exception: if the old server kept serving after a failed upgrade from below 022, call-consent changes made in that time may be announced to a friend a second time, so stop it at once. Consent itself stays correct.

When PostgreSQL restarts or fails over and closes a pooled connection (idle or in use), the server handles the connection error, discards that connection (including when PostgreSQL answers with `57P01`, `57P02`, `57P03`, or class `08`), and logs one fixed `{"error":"internal"}` line per lost connection without connection or query details. An in-flight request that was using the lost connection returns 500 or 503, uninvolved requests (including a request waiting on the same pool) continue normally on fresh connections, and the server does not have to be restarted. A failed attempt to open a new connection while PostgreSQL is unreachable rejects its caller without emitting that line. A request that gets no connection in time answers 503, and its log line says which it was: `database_pool_full` (every connection of the pool was in use, or the sign-in line, or one key's places in it, was full, or a wait in the line lasted one second) or `database_no_answer` (a new connection was not completed in time). A refused connection is still a 500.

Sign-ins wait in one line before the sign-in pool (`src/auth/sign-in-line.ts`). Keys this process has seen sign in go first, but after 8 places in a row the next goes to one who waits behind them; it holds their SHA-256 in memory only, so after a restart nobody goes first until seen again. The order decides who goes first, never an answer. A full line, 8 places per key and side, or a wait of one second answers 503 with `database_pool_full`. A retry of a finished account deletion whose phone left before the sign-in, or that the line refuses, is not counted and does nothing.

## Install ids

The database keeps the id of an installed app only as its SHA-256 (`accounts.install_hash`). Migration 029 hashes the rows that exist and empties `install_id`; a server rolled back to an older version still writes `install_id`, which the database hashes before storing the row. The registration limiter keeps the same digest in a Redis key for 60 seconds, so the hash alone must never be enough to close an account: replacing one takes the id itself, sent by the phone. Migration 029 sets `install_id` to NULL with an ordinary `UPDATE` and then runs `ANALYZE accounts`, so afterwards neither the rows nor the planner statistics hold an old id, and the database refuses any plain id from then on.

**The first database with real people is made new, after migration 029** (D-358; a condition of the first outside tester). It never holds a plain id and needs no clean-up. A database that did hold ids still has their bytes in its files: neither the `UPDATE` nor a plain `VACUUM` (autovacuum included) takes them out. To clear one, stop the server, run `VACUUM (FULL, VERBOSE) accounts` and, as a superuser, `VACUUM FULL pg_statistic`, and check that neither reports dead rows that cannot be removed yet (an older snapshot, such as a running `pg_dump`, keeps them).

It is good practice to stop the old server before you upgrade to 029 (the new server applies it at startup, and so does `npm run seed:m1`). 029 rewrites no table, so a server that is still running keeps seeing every account. Keep it that way: after a table rewrite (such as `ALTER COLUMN ... TYPE`) a request in flight can find no account and answer that its sign-in is over, and the app then gives up the account for good.

**Before the replacement of an account on the same phone (below) reaches testers, a human deletes every database dump and backup that still holds plain ids.** That means every copy taken before migration 029, and also a later copy of the database files or of the write-ahead log, because the log and the freed space in the files can keep the ids for a while. The human also deletes database server logs that can hold plain ids: those from before migration 029 (a constraint error on an account row wrote the whole row into them) and those from any time an older server ran after it, after a rollback: it sends the plain id as a query value, which Postgres writes to its log when statement logging is on; and those from any refused restore of an old dump or update by hand, where the refused row, with its id, is in the log.

## A new account on the same phone

A phone that has lost its sign-in registers again with the same install id (`POST /v1/accounts`, `src/auth/replace.ts`). Closing an account its owner still wanted is the worst mistake here, so one that was used is closed only when the request names it.

The second worst mistake is a blocked person who comes back, so the new account starts with the blocks against the old one, with the old one's own blocks, and with its call restrictions and their end times. A block placed on the old account only later holds too (below). All of this holds for one installed app, not for a person.

| The phone's account | What the server does |
|---|---|
| None | Registers as before. |
| Suspended or banned | 403 `suspended`, one answer for both; nothing is written. |
| Three used accounts of this phone were made within 30 days | 429 `rate_limited`, before any question; nothing is written. |
| Never used (also when the reply to a registration was lost) | Closes it and makes the new one, without a question; the same handle may be taken again. |
| Used, and the request names no account or another one | 409 `conflict` with the header `Existing-Account`; nothing is written. |
| Used, and the request carries that value in `Close-Account` | Closes it and makes the new one. |

*Used* means a saved profile, a friend request that the account sent (always, whatever became of it), one that it received and accepted or declined (never a held one, below), or a report filed. Reports are deleted after `REPORT_RETENTION_DAYS`, so an account that only ever filed one counts as unused from then on. For the limit a closed account does not count if all it did was to decline or block: closing itself declines what it had received, and such an account reached nobody. Accounts older than migration 023 have no creation time and do not count towards the limit. The value is an HMAC of the account id under `DISCOVERY_CURSOR_SECRET`; it is stored nowhere and never logged, and after a change of that secret the person is asked once more. A malformed one is 400. A handle that belongs to somebody else, including a closed account of another phone, is 409 without the header, and nothing is closed. One replacement runs at a time for the whole database and waits for whatever the old account is doing. At most two of one server hold a database connection at a time; the others wait without one. A registration gives up with 503 after 5 seconds, or at once when the account changes under it three times.

A closed account keeps its rows and its handle. To its friends it is gone from the friend list, profile, discovery and chat, and its pending friend requests end as after a block by it: sent ones read `cancelled`, received ones `declined`, run-out ones `expired`, with the same events. Its ringing or running call ends with the closing, as by its own cancel, decline or hang-up, told to the other person only; no missed call is pushed to the closed account. If a room repair holds the call's row just then, the loop that ends what may not go on ends it a few seconds later, and until then an accept and a token are refused; if another request for that call already waits for the row, the closing waits behind it, as a block does, and can then answer 503 with nothing changed; a row that the ring sweep holds is ended by the sweep itself, as expired. The closing only records the room: a late hang-up by the other person tries to close it itself and answers 200, or 503 if that try fails.

**A block placed after closing** (T-048 S4). Somebody may still have the closed account on an open chat and block it then. The living account of that phone is then *line-blocked* towards them, unless the two are connected (friends, or a pending request that both see): it does not find them in discovery, and their profile and a new request to them are 404. They see and do everything as before. A request they send to it answers 201 and reads `pending`, but is **held** (`friend_requests.held`): its recipient never gets an event, a push or a list entry for it, and an action on its id is 404. Nobody is told why. A request that was already on its way when the block was stored arrives as an ordinary one, like one made just before a block; it can be answered with a block.

**For a rollback past migration 030**, stop the newer server, then run `UPDATE friend_requests SET status = 'expired' WHERE held AND status = 'pending';`, then start the older one. The older server does not know `held` and would show those requests to the people who must not get them, who could accept them; a request that the newer server stores after the statement would be one of those. After the statement the app shows none of them, because it lists pending requests only, but the older server still returns them, as `expired`, in their recipient's list. It also has no line rule: the living account finds the person again.

**For a rollback past migration 032**, follow "Before a rollback" under "Practice calls: switching them on and off" below, with all its steps. The older server does not know `practice_requests` and would show requests to people who switched them off, so the switch stays off while it runs.

A friend request leaves the lists and answers 404 about 16 days after it was sent: 14 days until it expires, then 48 hours. Its stored row is deleted then only with `ERASING=all`.

## Invitation codes

With `INVITATION_REQUIRED=true`, a phone without a living account registers only with an unused code in the `Invitation-Code` header (403 `invitation_required` otherwise; the promise is in `packages/shared/src/access.ts`). A phone with a living account needs none. A code linked to a closed account (which brings its blocks and restrictions along) works only while `INVITATION_REQUIRED` is on; with it off the header is not read, the code stays, and the new account starts with none of them. Development and test read an absent setting as `false`. Staging and production must say `true` or `false`: without it the server does not start and prints `invitation_setting_required`.

Staff make codes using option 3 of the staff command. It displays each code once in four groups separated by spaces. For raw HTTP, send the 16 characters without spaces in `Invitation-Code`. The app removes the spaces automatically.

The table `invitations` (migration 036) holds the SHA-256 of each code, when it was made and until when it is good, and nothing about who got it. Migration 039 adds an optional `after_account_id` to an outstanding linked invitation so registration can carry over the old line's blocks and call restrictions. A used code (plain or linked) is deleted in the transaction of its registration, so no row the database shows leads from a code to an account afterwards (the deleted row stays in its files until PostgreSQL cleans them up); a registration that fails gives the code back. To withdraw a code, set its `expires_at` to `now()`. Only servers at migration 039 or later understand linked invitations; do not roll out linked-code issuance before every running server has migration 039.

A server from before migration 036 ignores the setting and asks for no code: do not roll back past it while registration has to stay closed.

## Friend calls: switching them off

`FRIEND_CALLS_ENABLED=false` turns friend calls off at the server, whatever an app asks. Development and test read an absent setting as `true`. Staging and production must say `true` or `false`: without it the server does not start and prints `friend_calls_setting_required`. It is read at the start, so changing it takes a restart.

While off, `POST /v1/calls` answers 409 `conflict` for valid requests. For a live friend call, accepting answers 409 `not_accepted` and asking for a token answers 403 `not_accepted`. An accept on a cancelled or otherwise finished call answers 409 `conflict`. If the ring expired, accepting answers 409 `ring_expired` and asking for a token answers 403 `ring_expired`. An unknown call ID gives 404 `not_found` on both routes. The join check removes whoever joins, nothing rings and no call is pushed. A person's `receiveCalls` setting and mutual consent express preferences and may still be saved while the server's switch is off. Mutual consent can still send the ordinary `consent.mutual` push. A server built from a commit before `f06bb521` does not know the setting and has friend calls on. A call that was live before the restart is ended by the loop below within about 3 seconds. Ending, declining and cancelling work. Practice calls have their own switch.

## Deleting one's own account

`DELETE /v1/account` (`src/auth/delete-account.ts`; the promise is in `packages/shared/src/deletion.ts`) closes an active account at once, as a replacement does. A suspended or banned account keeps its row, so that its phone stays refused; its sign-ins, requests and call end. A lift closes such an account and does not make it active: **never lift one by SQL** (below) while `account_erasures` has a row for it. Ten tries an hour for one account.

**What is cleaned automatically (T-052 F4, T-056 A4).** The running server cleans three things by itself (`src/auth/small-clean.ts`, every 5 minutes after a 60-second initial delay): (1) it empties `sign_in_hash` and `sign_in_kept_until` on `account_erasures` rows once their 24-hour window has passed (keeping the row), (2) it deletes expired invitation codes a full day after `expires_at` (including linked codes), and (3) it deletes stored files that are due, with their bytes (at the earliest 48 hours after a removal or replacement and 72 after a takedown, and only once the erase line has passed them), and the store's day counters older than yesterday. No kind of file is allowed yet, so (3) finds nothing. If a pass logs `{"error":"small_clean_failed"}`, step 1 or 2 failed (for example a transient DB error or lock timeout) or found no free connection; `{"error":"file_clean_failed"}` says the same of step 3. A step without a connection leaves the rest of the pass out. If the delete of the files fails, the same pass tries once more with at most 5 files; the word is logged also when that works. `{"error":"files_clean_late"}` says that a file is still there more than a day after it was due; after the erase line stood still, it can come until the backlog is gone. If a word repeats, check database health, locks, and pool saturation. The next pass retries automatically. The sign-in that asked gets the same answer for 24 hours, kept as its hash.

**What is erased and what is not (T-052).** `account_erasures` (migration 038) says by when the contents must be gone (30 days). With `ERASING=chats`, chats and `opener_*` columns that ended for good are erased 48 to 72 hours after the end, and the remaining account contents (profile, consents, calls, requests and bare friendship rows) must still be handled by hand. With `ERASING=all` the server erases those too (see "Erasing loop and operator commands").

For whoever erases by hand: only the account that asked has a row; earlier accounts of the same phone that a new one replaced (same `line_id`, `closed`) have none, so their profiles must be found by the line. Their chats ended for good when they were closed, and `ERASING=chats` erases them like any other such chat.

**For a rollback past migration 038:** an older server knows no `account_erasures`. Its lift would make a suspended account that was deleted active again, so while it runs, lift no account that has a row there.

A new account on the same phone afterwards is a first registration: the deleted account's blocks, call restrictions and count of used accounts do not go on to it, **unless** it registers with a linked invitation code from `makeInvitation` (migration 039), which rejoins the old line and carries them over. What makes this safe for now is that a new account needs a code from somebody who knows the person. **The invitation gate (below) must not be opened before the marks of T-052 E5 exist.**

## Who is shown without a sign-in

An account whose owner signed out, or whose sign-in ran out, cannot answer anybody, so strangers no longer see it (T-048 S6): it is missing from their discovery, and its profile and a new request to it are 404, the answer for an unknown, blocked or closed account. Those who are connected with it, friends and the two people of a pending request (a held one too), see it as before and can write. A sign-out must not look like a block to them, so nobody is told of it.

Two limits are accepted. A request that somebody sent before signing out can still be accepted; the new friend then never answers. And somebody with a second account that is not connected can see that a friend is missing from that account's discovery. A sign-out that the server did not hear of changes nothing until the year of the sign-in is over.

The sample profiles of `src/seed.ts` get a sign-in whose token nobody has, or nobody would see them.

## Alive and ready

`GET /healthz` answering 200 means that the process lives, nothing more.

`GET /readyz` answering 200 means that the migrations are done, that Postgres and Redis both answered within 1 s and that Postgres takes writes (`transaction_read_only` is off). Otherwise it answers 503 `{"error":"not_ready"}`; it does not say which of them failed. It asks over one database connection of its own, never more than one question at a time, and an answer may be 1 s old. The log says `not_ready` when the answer turns bad and `ready_again` when it turns good, as seen by whoever asks. While migrations run at the start, the server does not listen yet, so there is no answer at all.

`/readyz` is for the machine itself: the front door must never pass it on.

## Settings

Every setting the server reads, all from the environment. "Staging" means staging and production. A setting without a default there must be said. The start never prints a value: a wrong or missing one ends it with one word on stderr, mostly `startup_failed`. `settings-list.test.ts` holds this table to the code.

| Setting | Needed in | Default | If it is wrong or missing | Start says |
| --- | --- | --- | --- | --- |
| `DEPLOY_ENV` | everywhere | none | must be `development`, `test`, `staging` or `production` | `deploy_env_required`, `startup_failed` |
| `DATABASE_URL` | staging | local Compose | unreachable or not Postgres: no start | `startup_failed` |
| `REDIS_URL` | staging | local Compose | not a `redis:` or `rediss:` address, or no Redis at the start: no start; lost later: not ready | `redis_unreachable`, `startup_failed` |
| `DISCOVERY_CURSOR_SECRET` | staging | local only | under 32 characters or a `<...>` placeholder: no start; changed: cursors in use stop working, and a person at the step that asks about replacing an account is asked again | `startup_failed` |
| `CONSENT_ERA` | staging | `1` in development | lower than the database's: no start (see "Restoring from a backup"); higher: every consent goes off, for good, so raise it only after a restore | `consent_era_behind`, `consent_era_blocked`, `startup_failed` |
| `INVITATION_REQUIRED` | staging | `false` in development | `true` or `false` | `invitation_setting_required`, `startup_failed` |
| `FRIEND_CALLS_ENABLED` | staging | `true` in development | `true` or `false`; `true` in staging with a `.invalid` LiveKit host: no start | `friend_calls_setting_required`, `friend_calls_need_livekit`, `startup_failed` |
| `ERASING` | staging | `off` in development | `off`, `chats` or `all` (see "Erasing loop and operator commands"; `all` only after the dry run); anything else: no start | `erasing_setting_required`, `startup_failed` |
| `FILES` | optional | `off` | `off` or `on`. The file store is not built: leave it `off`, the server does not start with `on`. `on` needs three more database connections | `files_limit_setting_required`, `files_not_built`, `startup_failed` |
| `FILES_MAX_TOTAL_MB` | with `FILES=on` | none | a whole number from 1; a wrong one stops the start also when `FILES` is `off`. One line of accounts may hold only 2 % of it, so a very small total refuses every ordinary file (with `1`: every file over 20,971 bytes) | `files_limit_setting_required`, `startup_failed` |
| `FILES_MAX_EVIDENCE_MB` | with `FILES=on` | none | as `FILES_MAX_TOTAL_MB` | `files_limit_setting_required`, `startup_failed` |
| `MIN_CLIENT_VERSION` | optional | none | not `MAJOR.MINOR.PATCH`: no start; unsaid in staging: no app is ever too old | `startup_failed`, `min_client_version_unset` |
| `LIVEKIT_URL` | staging | `ws://localhost:7880` | must be `wss://` with a DNS name; a host that does not exist: the start is good, calls answer 503 | `startup_failed` |
| `LIVEKIT_API_KEY` | staging | `devkey` | wrong: calls fail at LiveKit | `startup_failed` |
| `LIVEKIT_API_SECRET` | staging | local only | under 32 characters: no start; wrong: calls fail at LiveKit | `startup_failed` |
| `LIVEKIT_WEBHOOK_ENABLED` | staging, `true` | `false` | off: no join is checked | `startup_failed`, `friend_calls_without_webhook` |
| `LIVEKIT_ROOM_SCOPE` | staging, `exclusive` | `own_calls` | anything else in staging: no start | `startup_failed` |
| `LIVEKIT_WEBHOOK_PORT` | optional | `3001` | the same as `PORT`, or `0` in staging: no start; taken while the webhook is on (`LIVEKIT_WEBHOOK_ENABLED=true`, which staging always has): no start | `port_in_use`, `startup_failed` |
| `LIVEKIT_SWEEP_ENABLED` | optional | `false` | `true` in staging: no start | `startup_failed` |
| `LIVEKIT_INVENTORY_INTERVAL_SECONDS` | optional | `15` | 1 to 3600 | `startup_failed` |
| `LIVEKIT_INVENTORY_ROOMS_PER_PASS` | optional | `50` | 1 to 1000 | `startup_failed` |
| `LIVEKIT_TOKEN_TTL_SECONDS` | optional | `60` | 1 to 60 | `startup_failed` |
| `CALL_OCCUPANCY_ENABLED` | leave unset | `false` | `true` in staging: no start until the test with a real LiveKit has passed | `startup_failed` |
| `CALL_RING_TIMEOUT_SECONDS` | optional | `60` | 1 to 120 | `startup_failed` |
| `CALL_MAX_DURATION_MINUTES` | optional | `120` | 1 to 525600 | `startup_failed` |
| `JOIN_CHECK_LOCK_WAIT_MS` | optional | `5000` | 1 to 60000 | `startup_failed` |
| `ROOM_CLEANUP_ALERT_ATTEMPTS` | optional | `5` | at least 1 | `startup_failed` |
| `ROOM_CLEANUP_ALERT_AGE_SECONDS` | optional | `60` | at least 1 | `startup_failed` |
| `PORT` | optional | `3000` | taken or out of range: no start | `port_in_use`, `startup_failed` |
| `DB_MAX_CONNECTIONS` | optional | `100` | the four pools, the readiness check's one connection and the staff command's two (with `FILES=on`, three more) must leave 10 of it free | `startup_failed` |
| `DB_FOREGROUND_POOL_SIZE` | optional | `10` | must hold the viewer slots, the pre-auth pool and 3 more | `startup_failed` |
| `DB_MAINTENANCE_POOL_SIZE` | optional | `3` | at least 1 | `startup_failed` |
| `DB_DELIVERY_POOL_SIZE` | optional | `6` | at least 1 | `startup_failed` |
| `DB_PRE_AUTH_POOL_SIZE` | optional | `3` | at least 2 | `startup_failed` |
| `DB_VIEWER_SLOTS` | optional | `2` | see `DB_FOREGROUND_POOL_SIZE` | `startup_failed` |
| `CONSENT_V3_ENABLED` | leave unset | `false` | `true` in staging: no start | `startup_failed` |
| `WARMUP_MIN_MESSAGES_EACH` | optional | `5` | 0 or more | `startup_failed` |
| `WARMUP_MIN_AGE_HOURS` | optional | `24` | 0 or more | `startup_failed` |
| `REPORT_RETENTION_DAYS` | optional | `30` | 1 to 365000 | `startup_failed` |
| `TALK_REQUESTS_PER_DAY` | optional | `20` | 1 to 1000 | `startup_failed` |
| `TALK_REQUESTS_PER_PERSON_PER_DAY` | optional | `2` | 1 to 100 | `startup_failed` |
| `TALK_OPEN_FOR_RECIPIENT` | optional | `5` | 1 to 100 | `startup_failed` |
| `TALK_SHOWN_PER_RECIPIENT_PER_DAY` | optional | `30` | 1 to 1000 | `startup_failed` |
| `TALK_REQUEST_TTL_SECONDS` | optional | `60` | 1 to 300 | `startup_failed` |
| `TALK_REQUEST_RETENTION_HOURS` | optional | `24` | 24 to 48 | `startup_failed` |
| `PRACTICE_CALL_MINUTES` | optional | `30` | 1 to 60 | `startup_failed` |
| `STAFF_NAME` | the staff command only | none | `s1` to `s999` | the command says that the settings are not complete |
| `STAFF_ACCOUNT` | the staff command, optional | none | no account of that id: the command does not start | the command says so |
| `STAFF_ADULTS_ONLY` | leave unset (staff command) | unset | `on` or unset | the command says that the settings are not complete |

Once the server listens, its log begins with `{"commit":"..."}`, the commit the image was built from (`unknown` outside an image), and one line for each doubtful setting, `min_client_version_unset` or `friend_calls_without_webhook`. A start that fails writes its one word to stderr; with no Redis, stdout may show `{"error":"internal"}` lines first. A webhook port that is taken also ends the start, while the webhook is on.

### For the first outside test

Fill in what is in `<...>`: as printed the block does not start, and once filled in it holds secrets, so keep it out of the repository. Leave out quotes around values where your env file loader passes them on as part of the value (Docker `--env-file` does). There are no calls, and no LiveKit is needed yet: the server starts without one, but wants the five LiveKit settings. Leave the address as it stands (`.invalid` never resolves) and make up a key and a secret. Practice calls stay off by their switch in the database, which is off unless an operator turns it on.

```env
DEPLOY_ENV=staging
DATABASE_URL=postgresql://<user>:<password>@127.0.0.1:5432/<database>
REDIS_URL=redis://127.0.0.1:6379
DISCOVERY_CURSOR_SECRET=<random, 32 characters or more>
CONSENT_ERA=1
INVITATION_REQUIRED=true
FRIEND_CALLS_ENABLED=false
ERASING=off
MIN_CLIENT_VERSION=0.1.0
LIVEKIT_URL=wss://livekit.example.invalid
LIVEKIT_API_KEY=<any word>
LIVEKIT_API_SECRET=<random, 32 characters or more>
LIVEKIT_WEBHOOK_ENABLED=true
LIVEKIT_ROOM_SCOPE=exclusive
```

1. Make sure PostgreSQL and Redis are running. As a PostgreSQL administrator, run `createuser --pwprompt outside_test_role && createdb --owner=outside_test_role outside_test_db` to create a login with its own password and a new empty database. Replace `outside_test_role` and `outside_test_db` with your chosen names. Use only letters and digits in the password so it can go directly in the database URL. The password in the local Compose file is for development only. Skip the development seed. `createuser` and `createdb` are PostgreSQL's client tools. Without them on this machine, this needs `psql`, as the administrator: `CREATE ROLE outside_test_role LOGIN;`, then `CREATE DATABASE outside_test_db OWNER outside_test_role;`, then set the password at the hidden prompt: `\password outside_test_role`. Never write the password into a statement: it stays in the history.
2. Save the settings above in a file outside the repository, with `DATABASE_URL` pointing to the new database. Load the same file into every server, erase and staff process with `node --env-file=<file>`, replacing `<file>` with the absolute path. A setting that already stands in your terminal wins over the file. So start each of these processes cleanly: put `env -i PATH="$PATH" HOME="$HOME"` in front of its command (before `timeout` where there is one), and add `TERM="$TERM"` for the staff command.
3. From `projects/yaarian`, run `npm ci` and `npm run build -w @yaarian/backend`, then `cd services/backend`.
4. Start the server first with `node --env-file=<file> dist/index.js`. It creates the tables at startup. Wait for `/readyz` to return HTTP 200 (`curl -fsS http://127.0.0.1:3000/readyz` with the default port).
5. From the same working directory in a second terminal, run `node --env-file=<file> dist/safety/erase/main.js check`. Then run `node --env-file=<file> dist/safety/erase/main.js dry-run`: on a new database every count is 0. Both must end with exit 0 (`echo $?` right after), `check` with `waiting_for_clock=false` in its first line and `result=ok` in its last, and `dry-run` with no line `after_go_on:`; anything else: stop, and for a waiting clock see [the erasing commands](#erasing-loop-and-operator-commands-t-052-f6). Then a person sets `ERASING=all` in the file (what it erases is gone for good, [read this](#erasing-loop-and-operator-commands-t-052-f6)); stop the server (Ctrl-C), start it again and run `check` again: exit 0, `erasing=all`, `waiting_for_clock=false` and `result=ok`. Only then run `STAFF_NAME=s1 node --env-file=<file> dist/staff/main.js` and use menu option 3 to make invitation codes.

`timeout -k 2 12 node --env-file=<file> dist/staff/waiting.js`, beside the running server, prints one line: how many urgent reports (minor safety, threats or violence, self-harm) nobody has opened, the age in whole hours of the oldest, and how many are about `STAFF_ACCOUNT`, which the first number leaves out. Exit 0: none waits that this reader may open (nothing waits at all only with `about_reader=0` as well); 1: some wait; 2: it could not look (one fixed word on stderr, unless stderr takes nothing either); `timeout` ends it with 124 or 137. It only reads, takes no argument, and needs no terminal and no `STAFF_NAME`.
The caller counts 0 only with the whole line ending in `result=ok` and 1 only with the whole line ending in `result=waiting`; everything else, whatever stands on stdout or stderr, means that it could not look.

## Build and image

The compose files that run this image with Postgres and Redis on one machine are in [`infra/server`](../../infra/server/README.md).

`npm run build -w @yaarian/backend` compiles to plain JavaScript and `npm start -w @yaarian/backend` runs it with `node` alone. `npm run test:built` runs friends, chat, calls and blocks against that build on a database it creates and drops.

The image is built from `projects/yaarian` with `docker build -f services/backend/Dockerfile --build-arg GIT_COMMIT=$(git rev-parse HEAD) -t yaarian-backend:<tag> .`, on a clean tree so that the commit is what is built. `npm run check:image -- <tag>` fails if an entry it names (`ENTRIES` in `scripts/check-image.ts`) is missing, if the image does not say its commit (`--allow-unknown-commit` lets that pass), or if it holds a `.env`, `.git`, `apps/`, `node_modules/.bin`, a test file or helper of our own, a package too many or one missing against `package-lock.json`, a package in another version than the lockfile's, or migrations that differ by name or content from those of its commit (run it in a clone that has that commit). `npm run test:built -- <tag>` runs the same end-to-end run against the image. The base is `node:24.23.0-trixie-slim`, pinned by digest (pushed 2026-12-01; 83 MB compressed for amd64).

Limit: the server and the LiveKit webhook listener both listen on `127.0.0.1` only, and there is no `HOST` setting. The container therefore works only with `--network host`; published ports (`-p`) reach nothing.

Run it with `--network host --read-only --cap-drop ALL --security-opt no-new-privileges --memory 512m --stop-timeout 60` (`stop_grace_period: 60s` in Compose). The server writes no file and holds about 94 MB at rest.

Stopping: allow 60 s (`docker stop --time 60`); Docker's own 10 s before it kills (exit 137) is too short. Measured on the image (T-051 J1), every case ending with exit 0: idle 0.2 s; a request under way 1.6 s, and 2.6 s over a kept-alive connection; a database that hangs 18 s; a request body that never ends 30 s. An events socket sign-in has the same 30 s limit as a request. The review of the limits (H15b) measured 30 s for a clean stop with silent connections open, and a little more with database work behind it.

## HTTP and signaling

REST uses the authorization bearer header. Send the complete shared request object, including any ID also present in the URL. Registration issues one 365-day session per successful install registration. The database stores the session digest. `POST /v1/session/renew` extends the current session's expiry to 365 days from the database clock and keeps the same token, so a sign-in lasts a year after its last renewal. A year is also worse in two ways than the 30 days before: a copied session token keeps working for up to a year without being used, and a phone given away without a reset opens the account for the next person, where each renewal (once the app renews at every start) gives it another year. `DELETE /v1/session` ends only the current session and does not end an active call. Neither of these two session routes takes a request body; one that sends a body is refused with 400 before anything is read or written. Accounts appear in profile reads and discovery after setting their interests and languages. Discovery accepts repeated `interests` and `languages` query keys and a server-issued cursor. The cursor authenticates the position, viewer, and sorted, deduplicated filters. Production requires a dedicated `DISCOVERY_CURSOR_SECRET`.

The public REST server caps request bodies at 16 KiB and replies with HTTP 413 and `{"error":"bad_request"}` when the body exceeds that size.

| Method | Path | Response |
| --- | --- | --- |
| GET | `/health`, `/healthz` | Health status |
| GET | `/readyz` | Ready or not (see "Alive and ready") |
| POST | `/v1/accounts` | Registration and session |
| POST | `/v1/session/renew` | Extended expiry (`{ expiresAt }`), keeping the same token |
| DELETE | `/v1/session` | Empty 204 response; ends only the current session |
| DELETE | `/v1/account` | Deletes one's own account (see "Deleting one's own account") |
| GET | `/v1/account/status` | Own account status (see "401 and 403") |
| GET | `/v1/catalog` | Public interest and language lists |
| GET, PUT | `/v1/me/profile` | Own profile. PUT accepts interests, languages and an optional bio. |
| GET | `/v1/profiles/:accountId` | Visible profile |
| GET | `/v1/discovery` | Filtered profile page |
| GET, POST | `/v1/friend-requests` | Up to 200 requests in `items`, or the created request |
| POST | `/v1/friend-requests/:id/actions` | Updated request (`FriendRequestAnswer`; on `accept`, includes the new `friendship` as `GET /v1/friendships` shows it) |
| GET | `/v1/friendships` | Up to 200 active friendships in `items` |
| GET, POST | `/v1/friendships/:id/messages` | Latest 200 messages in `items`, oldest first, or the created message |
| GET, PUT | `/v1/friendships/:id/call-consent` | Viewer consent projection |
| GET, PUT | `/v2/friendships/:id/call-consent` | Viewer consent projection with a receipt when offered |
| POST | `/v2/friendships/:id/call-consent/confirm` | Confirms the receipt |
| GET, PUT | `/v1/me/call-settings` | Own call settings |
| GET, PUT | `/v1/me/practice` | Own practice state and `requestsOn`. With practice calls switched off, `state` is `practice_off` even if `requestsOn` is true. |
| GET, POST | `/v1/talk-requests` | List or create practice requests |
| GET | `/v1/talk-requests/:id` | One practice request |
| POST | `/v1/talk-requests/:id/actions` | Acts on a practice request |
| POST | `/v1/calls` | Ringing call |
| GET | `/v1/calls/:callId` | Current call state |
| POST | `/v1/calls/:callId/actions` | Updated call |
| POST | `/v1/calls/:callId/token` | LiveKit token and origin. Send an empty request. |
| POST | `/v1/reports`, `/v1/blocks` | Empty 204 response |
| DELETE | `/v1/friendships/:id` | Removes a friend without blocking. No body; empty 204 response, also when the friendship has already ended or the id is no friendship of the caller. Ends both call consents and any live call of the two; the other person is told nothing of the friendship. |

Connect to `GET /v1/events` with `["yaarian.v1", sessionToken]`. The handshake selects `yaarian.v1`. The server checks the session and the event's delivery conditions in a short transaction before each shared `ServerEvent` frame. It checks deadlines after lock waits. An expiry timer and PostgreSQL revocation notifications also close idle sockets. Push dispatch is injectable. The default server delivers WebSocket events to its local sessions and has no external device push provider configured. M1 runs a single backend instance. WebSocket events and pushes are best-effort hints. Each channel queues up to 256 actions including active work, with four workers and FIFO dispatch per recipient. HTTP replies can complete while delivery is pending. Push eligibility for chat, mutual consent and rings is checked against current database state immediately before dispatch. The adapter receives an abort signal for the 1.5-second timeout and MUST honour it: stop work and settle promptly after the abort. Standard and VoIP calls share one budget of four outstanding provider calls, and a call keeps its slot until its promise settles, so an adapter that ignores the signal loses a slot for as long as it hangs, and four such calls make every later push a `delivery_dropped` warning. The conformance test in `src/delivery.test.ts` shows the contract: an abort-honouring adapter that times out never stops later pushes, to the same or another recipient. A standard push adapter that waits before submitting must call the supplied eligibility check at its send boundary. Socket authorization transactions run at most four at a time and one recipient's sockets are served in turn, so one locked session cannot exhaust the database pool. Once a provider accepts a notification, the backend cannot recall it. Drops and timeouts emit only the fixed code `delivery_dropped`. Pending hints can be lost on restart. Clients must resync over REST on reconnect and foreground. T-017 tracks a durable outbox with cursor replay.

Postgres serializes pair state transitions and token issuance with advisory locks keyed on the two accounts (the pair keys), not with account row locks. The one order of locks is: account keys, pair key, talk keys (`lockTalkKeys`: one exclusive key for each of two people, ascending; only a request to talk takes them, from `talk/`), `friend_requests`, `talk_requests`, the call row, `room_cleanup`. The call key stands where the talk keys stand, and no path takes both. Redis applies a shared 120-attempt registration budget and a five-attempt per-install budget each minute, after schema and handle validation. The global budget also limits legitimate registrations during a burst. An install ID is client-generated and can be rotated. No IP is used for registration throttling.

### An app that is too old

`MIN_CLIENT_VERSION` (`MAJOR.MINOR.PATCH`, unset by default) is the oldest app that the server lets in. Unset, nobody is refused and the `Client-Version` header is not looked at. A malformed value stops the start (`startup_failed`). **Raise it only when the newer app is with the testers**: every older app is refused from the restart on.

With it set, a request whose `Client-Version` is older, missing, malformed or sent twice gets 403 `client_too_old`, before the sign-in, the database and the rate limits. The log line has the word and the route, never the version. This holds for every route under `/v1`, `/v2`, `/v3` and later, except the list in `src/client-version.ts`: block, report and removing a friend; everything under a running call (not starting one); answering a friend request or a request to talk; writing a call consent; call settings and practice; renewing and ending the sign-in; deleting one's own account; the own account status; and the WebSocket, which carries no version. The reads that lead there are on the list too, so that an app started anew gets there: the own profile, call settings and practice state; the friendships, their messages and their consents; the friend requests; the requests to talk; and the profile of one person. Some listed routes can also start something (accepting, switching on): the body is not looked at. The health routes and the LiveKit webhook listener are not concerned.

Refused is what begins something new: a registration, a change of the profile, discovery, a friend request, a message, a call, a request to talk. `GET /v1/catalog` is refused too and needs no sign-in: it is how an app asks whether it is still too old.

Settings for practice calls (server configuration; the defaults are hypotheses to test):

- `PRACTICE_CALL_MINUTES`: how long a practice call may run (default 30, at most 60).
- `TALK_REQUEST_TTL_SECONDS`: how long a request to talk can be answered (default 60, at most 300).
- `TALK_REQUESTS_PER_DAY`: requests one person can make in a day (default 20).
- `TALK_REQUESTS_PER_PERSON_PER_DAY`: of those, to the same person (default 2).
- `TALK_OPEN_FOR_RECIPIENT`: open requests one person can be asked at once (default 5).
- `TALK_SHOWN_PER_RECIPIENT_PER_DAY`: requests one person is shown in 24 hours, from 1 to 1000 (default 30); further ones are held.

The Compose LiveKit service sets `room.auto_create: false` through `LIVEKIT_CONFIG`. Apply the same admission setting in deployed LiveKit. The backend provisions a two-participant room after acceptance commits. Before minting, it checks the room and repairs it if LiveKit evicted it. The JWT expiry is at most the call deadline and the configured `LIVEKIT_TOKEN_TTL_SECONDS` (1–60, default 60). `CALL_MAX_DURATION_MINUTES` defaults to 120. The backend retires over-age accepted calls and replaces an empty accepted call when either friend rings again. The integration suite verifies that LiveKit refuses a valid room-scoped JWT when the room is absent.

End, block, and expiry enqueue cleanup in the same transaction as the call state change. Cleanup attempts both participant removals, deletes the room, and confirms absence. An already-issued JWT may still be admitted while cleanup is unconfirmed, for example during a LiveKit control-plane outage, until a cleanup retry succeeds. Token expiry is not a guarantee (see "What token expiry does not guarantee"). The backend commits the application state and retries with backoff. End and expiry return 503 for teardown this request queued when it remains unconfirmed. A block that is stored answers 204 whatever becomes of the room (D-472): the reply still waits for the first close attempt, and if that attempt itself fails (for example the database), the fixed code `block_room_close_failed` is logged, at most once a minute, and the recorded cleanup goes on. So a 204 for a block does not say that the room is gone. A block also ends the open requests to talk of the two, and waits for whoever is writing one of them or holds the pair key, as a yes to one of them does; a yes, also a repeated one, gives up after 3 s with a 503. It stores nothing then, unless the time ran out in the COMMIT: rarely such a 503 hides a stored yes, and the repeat gives the same call. If the wait passes the statement limit, the block answers 500, is not stored and has to be sent again. Removing a friend answers 204 only after a confirmed COMMIT; if the first close attempt fails after that, the fixed code is `unfriend_room_close_failed` and the recorded cleanup goes on. A lost answer to the COMMIT can give a 500 although the removal is stored, and sending it again is safe. The 204 is the same answer when there was nothing left to remove, but its time is not made equal. It is all or nothing: if a call of the two is held by another for 5 seconds, it answers 503, stores nothing and has to be sent again. A room that LiveKit does not close gives no line of its own: `room_cleanup_stuck` tells of it. The backend emits one fixed-code `room_cleanup_stuck` warning per cleanup when either `ROOM_CLEANUP_ALERT_ATTEMPTS` (default 5) or `ROOM_CLEANUP_ALERT_AGE_SECONDS` (default 60) is reached.

Each CreateRoom carries the opaque nonce of a committed provisioning attempt. A successful response or a room probe matching that nonce proves the request arrived. The backend sends each attempt once. Configure intermediaries to forward each CreateRoom at most once. A duplicate forward after cleanup can recreate the room and admit an already-issued JWT; this duplicate-forward window is an accepted limitation.

### A call with one person in it ends

With `CALL_OCCUPANCY_ENABLED=true` (default `false`), the backend asks LiveKit every 3 seconds who is in the room of each accepted call. The first look comes 3 seconds after the server started, not at the start. It ends a call that had fewer than two people for 30 seconds, without a break, for friend and practice calls (D-302). Only time between two answers of LiveKit that was all seen counts, with a tolerance of 250 ms, so a lone person waits at least 29.75 seconds and usually 30 to 33. A slow first answer adds a look. An error or a missing answer never counts as empty, and a call past its deadline is left to the deadline's own rule.

The 30 seconds start again at the first arrival of each person (an allowed join, or a look that shows them), at a look that shows two people, in a new room, and after more than 10 seconds without an answer. For somebody who was there before, an allowed join alone starts nothing: only a look that sees two people does. A return of less than 3 seconds, or of up to about 10 seconds while LiveKit does not answer, can fall between two answers, so it may not save the call, also when it happens again and again.

Staging and production refuse to start with the flag on until a logged test with a real LiveKit has passed (D-302). The loop keeps its counts in memory, so it assumes a single backend instance (M1); a restart starts every wait again. It logs `call_occupancy_failed` and `call_occupancy_slow` at most once a minute each while the state lasts, and `call_occupancy_recovered` or `call_occupancy_slow_over` once when a logged state is over. A pass is slow when it takes more than 9 seconds: passes start every 3 seconds and never two at once, so the next one then comes 12 seconds after it, past the 10 seconds a wait bears. A pass of more than 10 seconds also starts every wait again. The loop checks before each further end whether the pass has already taken that long, so an end that was right can be followed by the warning. A pass without accepted calls asks nothing and changes neither state. A call row that stayed locked for 2 seconds (a hang-up or a join check holds it) logs no line, and the next look tries again. When the server closes, the loop starts no new question and no new end.

### A call that may not go on ends

Every 3 seconds the backend also ends each live call that may no longer go on: a block, an account that is not active or not declared adult, a restriction, a practice call while the practice switch is off, or a friend call while friend calls are off. So after an operator writes such a change by SQL, the calls end within about 3 seconds, plus the time to work through the list (51 calls took 0.3 s of that on a developer machine); the other person sees an ordinary end. The phone of a suspended person gets no event and is removed by the room clean-up. A call whose row is held is tried again at the next pass; while a stale room of it is being repaired that can take about 20 seconds. A room repair or clean-up of a live call starts no new request to LiveKit later than about 4 seconds after it took the call's row, and then pauses. A block does not wait for the repair itself and is then stored at once; it does wait when another request for the call, such as a token request or a hang-up, already waits for its row (about 6 seconds, and rarely up to about 10 seconds behind the clean-up of an earlier call of the same two people). Measured with a token request waiting while each LiveKit answer took 1.6 s: the block was stored after about 4.8 s and answered after about 9.6 s, because it then ends the call itself and waits for the room to close; with 1.9 s answers, after about 3.8 s and 9.5 s (the repair then pauses one request earlier). If the block skipped the row, this loop ends the call. While passes fail, `call_must_end_failed` is logged at most once a minute.

A held call row costs the pass that meets it the whole wait for its lock: each adds about 0.25 s, and the calls behind it in the list wait that long too.

### What token expiry does not guarantee

Measured on LiveKit v1.14.1, a room JWT was admitted up to about 59 seconds past its signed expiry and refused at 60.5 seconds, so first admission can follow the signed expiry by about 60 seconds (about 120 seconds after minting at the 60-second default). Expiry also does not end media for a client that is already connected on self-hosted LiveKit. The earlier "bounded by the token TTL" and "a few seconds of verifier tolerance" statements were wrong. The media-termination guarantee is pending human decision D-004 and is implemented separately in T-019. Nothing in this backend settles a record because a token expired.

### Provisioning records (no timer settles them)

All LiveKit requests for provisioning and cleanup refuse redirects. Only a failed first connection (connection refused, DNS failure) with no response counts as "not sent" and allows a fresh attempt. A redirect, any HTTP error, a timeout, a reset or a mismatched reply leaves the outcome uncertain and the record fenced.

`room_provisioning` holds at most one record per call, with a state:

| State | Meaning |
| --- | --- |
| `sending` | CreateRoom is reserved or in flight. A restart leaves it here. |
| `ambiguous` | The outcome is unknown. |
| `released` | An operator asserted that no CreateRoom for this nonce can still arrive. |

| Transition | Trigger | Done by |
| --- | --- | --- |
| none to `sending` | Reservation commits before the request | Request path |
| `sending` to deleted | Not sent (first-connection failure), or the create succeeded | Sender |
| `sending` to `ambiguous` | Any uncertain outcome | Sender |
| `sending` or `ambiguous` to deleted | A probe shows the room carries the record's nonce (it arrived) | Cleanup pass, mint, accept |
| `sending` or `ambiguous` to `released` | Operator release | Operator only |
| `released` to deleted | Next pass | Cleanup pass (terminated call) or accept/repair (accepted call, which then reserves a fresh attempt) |

There is no other exit and no clock in any transition. `room_cleanup` holds the terminated calls whose room is still to be removed. A cleanup pass probes, deletes a record only on the transitions above, closes the room, and deletes the cleanup row only when the room is confirmed absent in that pass and no provisioning record remains. Every step is idempotent, and a restart simply repeats the pass. A record that stays uncertain backs off (at most 30 seconds between passes) and emits the fixed-code `room_cleanup_stuck` warning once. The same warning is raised once per record for an accepted call whose provisioning record stays uncertain, on the same `ROOM_CLEANUP_ALERT_ATTEMPTS` and `ROOM_CLEANUP_ALERT_AGE_SECONDS` thresholds (passes are counted in `room_provisioning.attempts`, age from `started_at`). While a record is fenced for a call, that call's end answers 503 for the request that queued it, a block answers 204, and a repeated block answers 204 without touching the rows. Only that call stays fenced; the pair can ring again.

A room for an erased call is still owned through its retained `call_refs` ID, so the webhook and the enabled sweep retry closing it through the inbox until a probe confirms it is gone.

### Operator recovery

When `room_cleanup_stuck` appears, list the stuck records:

```sql
SELECT * FROM room_reconciliation WHERE provisioning_state IN ('sending', 'ambiguous') ORDER BY started_at;
```

If LiveKit lists a room named `call_id`, do nothing: the next pass sees the nonce and removes it. Otherwise release the record only in this order:

1. List the records (query above) and note the `call_id` and `nonce` to release.
2. **Stop the backend and confirm it is down**: the process or service is stopped, and the health endpoint (`/health`) no longer answers. M1 runs a single instance, so this is the independent proof that no sender is alive. A free advisory lock is not that proof: Postgres can end the sender's session (for example an idle-session timeout, which the sender notices late), which frees the lock while the sender is still running and can still send. A release taken then clears the records, and the resumed sender creates a LiveKit room that has no record and no cleanup. Never release while the backend runs.
3. **Confirm every intermediary between the backend and LiveKit is drained or restarted**, or that there is none: nothing it still holds may be forwarded to LiveKit later. A hop that looked empty while the backend was still running proves nothing. Check it after the backend is down.
4. Run the release below.
5. Check that it took effect (see below), then restart the backend.

The record's age proves nothing about the sender: a reserved CreateRoom can start late. So the sender and the release also share one lock, as a second line of defence. A sender holds a session-level advisory lock for the call (`room_send:<call_id>`) from before it re-reads its record until its request has finished, and it sends only while the record is still `sending`. The release below takes the same lock with `pg_try_advisory_xact_lock`. While any sender for the call holds it the release changes nothing, so run it again later. A sender that starts after a release finds the record `released` and sends nothing. The lock does not replace step 2, and a held lock after step 2 is not a sign of danger by itself: a sender whose process has died drops its connection and the lock once Postgres notices, which is prompt for a process that exited, but after host loss or a network partition Postgres keeps the session until TCP keepalive fires. Releases are refused meanwhile, which is fail-safe. To see a held `room_send` lock:

```sql
SELECT pid, granted FROM pg_locks
WHERE locktype = 'advisory' AND (classid::bigint << 32 | objid::bigint) = hashtextextended('room_send:' || $1::text, 0);
```

Running the release twice is harmless:

```sql
WITH released AS (
  UPDATE room_provisioning SET state = 'released', released_at = clock_timestamp(), updated_at = clock_timestamp()
  WHERE call_id = $1 AND nonce = $2 AND state IN ('sending', 'ambiguous')
    AND pg_try_advisory_xact_lock(hashtextextended('room_send:' || call_id, 0)) RETURNING call_id
), cleanup AS (
  UPDATE room_cleanup SET retry_at = clock_timestamp() WHERE call_id IN (SELECT call_id FROM released) RETURNING call_id
)
UPDATE calls SET room_retry_at = clock_timestamp() WHERE id IN (SELECT call_id FROM released) AND state = 'accepted';
```

Check the outcome with `SELECT provisioning_state FROM room_reconciliation WHERE call_id = $1`. A row still `sending` or `ambiguous` means the release did nothing (a sender still holds the lock, or the nonce did not match): look for `room_send` holders with the `pg_locks` query above, and run the release again once step 2 holds. `released`, a NULL `provisioning_state` (the record is gone, cleanup still pending) or no row means it took effect. The next pass deletes the released record, closes the room and deletes the cleanup row; for an accepted call the retry loop reserves a fresh attempt. If the release was wrong and the old create arrives later, a terminated call's room is closed by any later cleanup, and an accepted call's room fails the nonce check and is fenced again.

Migration 006's carried-forward `legacy:` nonces cannot match a live room marker, and migration 008 marks every existing record `ambiguous`, so each needs the operator release above once the room is confirmed absent and nothing can still arrive. No production data exists yet.

The room of an erased call is not in that view. If it stays, it is here:

```sql
SELECT room_name AS call_id, kind, work, attempts, received_at FROM livekit_inbox i
WHERE state = 'pending' AND alerted AND NOT EXISTS (SELECT 1 FROM calls WHERE id = i.room_name) ORDER BY received_at;
```

Make LiveKit reachable, or delete the room `call_id` on the LiveKit server (that name is never used again); leave the row, which ends by itself at a later try.

### Practice calls: switching them on and off

Practice calls are off in a new database. They are switched by SQL, and only the switch changes:

```sql
UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice';   -- on
UPDATE call_kind_switches SET enabled = false WHERE kind = 'practice';  -- off: also ends the running practice calls
```

One person is barred, and the bar is lifted again, like this. A bar ends their running practice call too. It has no end unless you add `restricted_until`, and it replaces a bar that is already stored, also one that has run out:

```sql
INSERT INTO call_kind_restrictions (account_id, kind) VALUES ('acct_…', 'practice')
ON CONFLICT (account_id, kind) DO UPDATE SET restricted_until = EXCLUDED.restricted_until;  -- bar
DELETE FROM call_kind_restrictions WHERE account_id = 'acct_…' AND kind = 'practice';  -- lift
```

**Before they are switched on**, all of this must hold (design t041-s6, section 11, row by row). Also measure the database connections again before a second server, or before clearly more than 50 people use it at once (D-481).

1. One person can ask another, who can say yes or not now, and a yes starts the call. Two requests at the same moment never block each other for good and never pass a limit.
2. Everybody can switch practice requests off without losing calls from friends, and gets only so many a day.
3. Old requests are deleted, because they say who asked whom, but not before 24 hours.
4. It is decided how long the record of who was in a call, and the calls themselves, are kept.
5. A call ends within seconds after a block, a closed account, a suspension, a bar or the switch going off, and looks like an ordinary hang-up.
6. A call with only one person in it ends after 30 seconds. Its own switch goes on only after a logged try with a real LiveKit and both reviews of the last repair (D-431).
7. It is measured on real phones that 30 seconds do not end healthy calls, and the user has seen the numbers (D-302, D-305).
8. Two real phones hear each other.
9. Both people have confirmed an email address (D-276).
10. The app screens: asking, waiting, the card, the call, the barred and "Confirm your email" notices, the right name. The app knows the five new words of the server.
11. In a call the screen reader cannot reach what lies under the call screen, and says when a block failed.
12. After a block that worked, the app no longer says "Couldn't block this person" (D-363).
13. A phone whose clock is a few seconds wrong can still join, and the phone's log no longer names the other person's sound track.
14. One stuck record of a call no longer holds up the others.
15. The database connections are measured with everything running, with several people asking the same person at once.
16. A new account on the same phone keeps blocks and bars, and signed-out people are hidden from strangers.
17. Every change to the code of the requests gets both strict reviews.
18. `PROJECT.md` says that the first version sends no push.
19. Somebody reads the reports and can bar or suspend a person quickly (at least a written, tried procedure with a named person), and that person's phone does not lose its key by it.
20. The legal and age work is done (D-276).
21. Last of all, the user's own separate yes (D-276): the owner of the product, not a person who uses the app.

**Settings** are listed under "Settings for practice calls" above, and `TALK_REQUEST_RETENTION_HOURS` under "Safety and privacy".

**Log words.** `join_refused` and `attendance_unwritten`: below. `call_must_end_failed`: a pass that ends what may not go on failed; it comes again in 3 seconds. `ring_sweep_failed` and `talk_sweep_failed`: the once-a-second sweep of rings or of requests failed (requests then run out late). `talk_delete_failed`: old requests were not deleted this time. `talk_event_failed` (a request to talk) and `friend_event_failed` (a friend request): an event about a request could not be sent; the app reads the state again when it comes back. `talk_insert_met_row`: a request could not be stored because a row was in the way, which is a fault of the server: report it. `block_room_close_failed`: a block is stored but the first close of the room failed. `unfriend_room_close_failed`: the same for a removed friend.

**Before a rollback** to a server without these requests: switch off; wait for the configured life of a request (`TALK_REQUEST_TTL_SECONDS`, up to 300 s); check that this gives 0 (the switch ends running calls within seconds):

```sql
SELECT count(*) FROM calls WHERE kind = 'practice' AND state = 'accepted';
```

Only then stop the newer server and start the older one. A request that is still `pending` stays so until the newer server is back, which is harmless.

### Practice calls: `attendance_unwritten` and `join_refused`

`attendance_unwritten` means that the record of who was in a practice call could not be opened or closed (the database is slow, locked or down or refuses the row, or the join had under a second of its time left): the line removes nobody and that connection does not count, so check the database if it keeps appearing. It can also follow the leave of a friend call, which has no record, because a leave event does not say what kind of call it is.

`join_refused` with a `reason` means that somebody's join of a practice call was refused by the rule and they are being removed. Nothing needs to be done unless one reason keeps repeating, for example `room_outdated` (apps arrive with an old room) or `kind_disabled` (the practice switch is off).

## Restoring from a backup (consent era)

The server serves an ordered-consent **era** (design #106 section 11, W4). The durable authority is `CONSENT_ERA` in the deployment configuration, which lives outside the database backup. It is required in staging and production and defaults to 1 in development and test. The database keeps the era it last served in the one-row table `consent_era`. At startup, after the migrations:

- `CONSENT_ERA` equal to the stored era: the server starts and serves at once. It takes no row lock, so consent writes in flight do not delay it. (It does read the era table, so a lock on the whole table, such as another process's `ALTER` or `LOCK TABLE`, is waited for inside the same 5 s budget and ends in `consent_era_blocked`.)
- `CONSENT_ERA` higher: the restore barrier runs in one transaction, then the server starts. Every friendship's consent goes OFF on both sides, writer fences, decided ops and confirmations are cleared, counters restart, receipt generations move forward (so every outstanding receipt is refused; a pair whose consents have been erased has no generations to move, and needs none, because an ended friendship accepts no receipt and a new one is a new row), and the era is stored. Call eligibility is gone with the consent rows: mint, join and ring need mutual consent.
- `CONSENT_ERA` lower: startup fails, prints the fixed line `consent_era_behind` and nothing else, and changes nothing (a stale configuration or a stale primary).
- Another process still holds consent locks (a consent write in flight, or a deadlock) for longer than the barrier's one 5 s lock budget (the era row and every consent table together, counted from the start of the barrier, not per lock): startup fails, prints the fixed line `consent_era_blocked` and nothing else, and the barrier is rolled back with nothing stored.

A write made under an older era is refused with 409 era before any effect (ordered writes, slice 6), and a restored ON is never served once the barrier has run. Every consent write (the v1 and v2 PUT, the v2 confirm, and ordered writes) reads the stored era as its first statement and holds it to COMMIT: a process whose configured era differs from it answers 503 and writes nothing, and the barrier waits for writes in flight. **The fence covers consent writes only.** A stale process keeps serving reads (GET, room tokens, call ring and join) from whatever the database holds, so step 1 below is required, not optional.

To restore a backup:

1. Stop every backend process and confirm none is running (the health endpoint no longer answers).
2. Restore the database from the backup.
3. Set `CONSENT_ERA` to a number **greater than every era this deployment has ever used**. Take the number from your own deployment history, never from the backup (the backup holds an older value).
4. **First read "A restore brings erased things back" below.** Then start the backend. The executable prints one fixed line on stderr and exits with code 1 when it cannot start:
   - `consent_era_behind`: the number was too low. Raise it; do not edit `consent_era`. Nothing was changed.
   - `consent_era_blocked`: an old process is still writing consent. Repeat step 1 (stop it), then start again. Nothing was changed.
   - `startup_failed`: any other failure (for example the database is unreachable). The line carries no cause and no era value; look at the database and the configuration. Nothing is stored unless the barrier committed.

Eras are never reused: reusing one makes writes from that era valid again. A restore into the same era is undetectable by the software, because nothing in a backup shows that it is one: the bump in step 3 is a deliberate operator step, and a restore that skips it serves the restored consent state. Keep a written list of the eras used.

**A restore brings erased things back.** The steps above settle the consent state and nothing else. A backup from before brings back what was erased since it was made, and it loses every deletion, block, ban and keeping of a report made since. Nothing outside the database records them, so this version cannot repeat them. The first outside test therefore has no backups and supports no restore (D-541, D-544): if the server is lost, the test begins anew. If a backup is restored all the same, let no app reach the server until a person has settled what to do about what was lost (notes: `e6-restore-notes.md` of T-052). And do not go on to step 4 above yet: **the server stays stopped until a person has put back what was lost** (first of all: which reports have to be kept) **or has secured a copy of them.** A start deletes things in every mode (see "What `off` does not stop"), and a report that was marked as kept after the backup was made has lost that mark. If nobody can say what was lost, do not start from that backup. The staff command (below) can preserve a report while the server is stopped. Then, with the server still stopped:

1. Run `ANALYZE` on the database.
2. Run `erase check`. While the line has not moved since the backup it says `waiting_for_clock=true` if the backup is more than 24 hours old, `would_move_hours=` says how far `go-on` would move the line, and `due=` counts only what had ended before the line. Compare the clocks. `erase go-on` shows the move and `erase go-on --yes` makes it.
3. Run `erase dry-run`. If step 2 said `waiting_for_clock=true` because the line is old, and the line has not been moved, it says `status=erase_waits_for_clock reason=clock_ahead`, with the counts below `after_go_on:`; otherwise, as with a younger backup, it gives the ordinary counts.
4. Only now go on to step 4 above, with `ERASING=off` or what it was. With `chats` or `all`, what was due is erased again; what had not yet been closed in the backup stays.

These commands need no server that has run. They neither use nor apply `CONSENT_ERA`: that happens at the start. They run no migration, so on a backup from an older build they can answer `erase_failed`, and the staff command refuses an older database. Then only a start of this build's server brings the tables up to date, and it deletes as said, so start only once the copy is secured.

Tried: `ANALYZE`, `check`, `dry-run`, `go-on`, `go-on --yes` and the staff command's preserve, on a filled database made to look restored (line 34 days old, old consent era, no server started since), with development settings; a database two migrations behind answered as usual, one six behind with `erase_failed`. Not tried: a restore from a real backup, staging or production settings, a large database, and the start after these commands.

## 401 and 403: a suspended person keeps the sign-in

The app erases its key on our 401, so 401 `unauthorized` means only that the sign-in is over: a wrong, ended or run-out key, or a closed account. A valid key of a suspended or banned account gets 403 `suspended` on every route but `POST /v1/session/renew`, `DELETE /v1/session`, `DELETE /v1/account` and `GET /v1/account/status`, which says until when and why. A 401 found later in a signed-in request is checked against the session once more; if that does not show the sign-in is over, the reply is 403, or 503 (active again, or not to be read). That second look has a second of its own, so a v3 answer may come that much after its held time. The WebSocket refuses or closes such an account; the app cannot read why, retries with growing pauses and keeps its key.

Two columns of `accounts` hold the detail (migration 035): `suspended_until` (empty: until somebody lifts it) and `status_reason`, one of five broad words (empty reads as `rules`). Only a suspended or banned account may have them, and only a suspension has an end, from 2020 to the year 9999: a ban clears the end in the same statement, and lifting or closing clears both. A time in `suspended_until` ends nothing by itself: the server loop that does so comes with T-053 S3, and until then nobody ends a suspension at its time. Rollback: an older server ignores both columns.

**No suspension, ban or lift by plain SQL** (D-494): it leaves open requests behind that tell the other person something, and writes no line in the log. It is to be done by the staff command only (below). Going back to a server older than this rule while somebody is suspended costs that person the account.

The requests that a suspension or ban ends are told to the others by the running server, which hears their ids from the database. If it is away, or that connection breaks at that moment, the events are lost, as every event may be (events are hints, and apps load anew when they connect); nothing is stored for them. A server that has had no socket connection since it started does not listen yet; its calls then end at the ordinary 3-second pass.

## The staff command

Run the staff command in a real terminal beside the running server with the same settings. In a checkout, run it from `projects/yaarian/services/backend` with `STAFF_NAME=s1 node --import tsx src/staff/main.ts` or, after building, `STAFF_NAME=s1 node dist/staff/main.js`. With the image, where `server.env` holds the server's settings, run `docker run --rm -it --network host --read-only --env-file server.env -e STAFF_NAME=s1 yaarian-backend:<tag> node dist/staff/main.js` using the same image as the running server. It takes two database connections and needs `STAFF_NAME` (`s1` to `s999`). Run one at a time. It may be given `STAFF_ACCOUNT`, the reader's own account id (`SELECT id FROM accounts WHERE lower(handle) = lower('…')`), so that reports about the reader are not shown and nothing is decided about that account; without it the command says at every start that this protection is off. `STAFF_ADULTS_ONLY=on` offers the reason `adults_only` for a child-safety report; leave it unset until the legal work has decided. It runs no migration, and refuses a database of another version than its own. It ends with 0 when left, 1 when it refused to start or lost its terminal, and 130 on Ctrl-C.

**It can** list the open reports, show one, and show the suspensions and bans in force; preserve a report; suspend (only until lifted: nothing ends a suspension at a time yet), ban and lift; empty a bio; close a report with a result and one sentence; make a plain invitation code; and close a living account for a lost phone and issue a linked invitation code (while `INVITATION_REQUIRED` is on). Each decision shows what it does and is taken only when the word shown is typed. **It cannot** search, run a query, reopen a closed report, or read a report about the reader. The running server ends the calls and tells the others, so it must be running; a lift is refused while a call of the person is still being ended. If closing an account for a lost phone returns unknown and the account turns out to be closed, no code was made: use "Somebody lost their phone" with the same handle to make a linked code.

Somebody who deleted their account and comes back gets a linked code, not a plain one ("Somebody lost their phone" with the old handle, which stays theirs after the profile is erased). With a plain code the old and the new account are not known as one person's, and blocks do not carry over. An account deleted while suspended or banned gets no linked code until that is lifted; do not give a plain one instead.

**Bios.** A report shows the bio kept with it (a report from a profile) and the one the person has now, and says whether they differ. **Empty the bio** when the text on the screen breaks the rules and taking it away is enough: a phone number or a link, a rude or misleading line. Only the text shown is emptied; a text written meanwhile stays and is answered with "It changed meanwhile". The person is not told and can write a new one. **Suspend** (or ban) when they do it again (the report lists "empty bio" under earlier decisions), or at once when the text is grave: a child, a threat, self-harm. Then empty the bio as well, because a suspension leaves it stored. The log line names the account and the reader, never the text or who reported. The bio of a person who deleted the account is not shown, only the copy in a report.

**After "It is not known whether it was done"** the database gave no answer in time. The command reads again and says what is true at that moment. A write may still arrive later, so look once more, after a little, before doing it again; doing the same decision again changes nothing and says that it is already so.

## Bio and the question on a friendship

`accounts.bio` (migration 040) is empty or the person's own short text. `PUT /v1/me/profile` replaces it, empties it with `null`, and leaves it as it is without the key; writes that carry the key are limited to 20 an hour per account. It is on a card by the same rules as the rest of the card, and it is in no log line, event or push. An accepted request that carried a question leaves it on the friendship (`opener_*`), which `GET /v1/friendships` gives to both; it is no message and counts for no warm-up. A report from a profile keeps the bio of that moment in `reports.bio`, for as long as the report. A server older than 040 reads and writes none of these columns. Stop the server for migrations from 040 on, and never start a server from before the bio (T-055) on that database again: it answers 500 for the request lists of both people once one of the ten questions has been sent (Astra A13).

Migration 042 (`042_erase_ground.sql`, T-052 F1) adds `accounts.barred_at` with its trigger, the singleton `erase_line`, `friendships.chat_erased_at`, the report-evidence backfill and drop of `reports_message_id_fkey`, indexes and disabled column/index statistics; nothing is erased by it yet. Because disabling statistics only prevents new samples (existing samples stay), run 042 on a fresh database before first data. **Stop the server for migration 042 (as for 040):** if the server is still running, 042 can end in a deadlock and roll back with nothing changed — stop the server and run it again.

### Erasing loop and operator commands (T-052 F6)

`ERASING=off|chats|all` must be set in staging and production (`off` in development and test); a change takes a restart. `erase_line` advances about once a minute in all modes so that report cutoffs match for every reason even while erasing is off. What the erasing loop erases:

- `off`: none of what follows. The server's other clean-ups go on (see "What `off` does not stop").
- `chats`: the messages and `opener_*` of pairs that ended for good before `erase_line`, about 48 hours after the end (500 messages per transaction, 1 s budget, 250 ms lock timeout, 20 ms pause). For the first outside test the server does not stay at this mode: it starts at `off`, then the dry run, then `all` ([the steps](#for-the-first-outside-test)).
- `all`: the chats, and also friend requests of every outcome 48 hours after their expiry (about 16 days after they were made); the consents and friend calls of pairs that ended for good; the profiles of accounts closed for good (deleted, replaced or closed by staff) 28 days after the closing; a friendship row once a profile of the two is erased and nothing hangs on it. Last, an account of which nothing is left to erase is marked `erased_at`. The account row with its handle and dates, its `account_erasures` row, the installation hash of a suspended or banned person who deleted, blocks, reports with their copies, and what staff decided stay.

**A person chooses `all`,** after reading `erase dry-run` on that server; the program does not check that anybody did. What it erases is gone for good. Once `all` has run on a database, run only the build that brought it or a newer one on that database, also beside it (staff and operator commands). Set back to `chats`, the loop goes on erasing ended chats and nothing else; set to `off`, the loop erases nothing more. The other clean-ups go on either way. Neither brings anything back. Nothing erases practice calls or their attendance yet (a practice request that led to no call is deleted 24 hours after it ended): keep practice off until something does, or an account that has a practice call is never finished and is late.

**What `off` does not stop.** In every mode the running server deletes reports whose time is over and that are not marked as kept, practice requests that led to no call, 24 to 48 hours after they ended, invitation codes a day after their end, stored files that are due, with their bytes, day counters older than yesterday (UTC), and its own finished work records; and it empties sign-in hashes after their time. A start with a higher `CONSENT_ERA` deletes every consent.

After a restore or a big load, run `ANALYZE` on the database before `ERASING` is `chats` or `all`: without fresh statistics, on a very large database, the last count of an account can run out of its one second, and the account is never finished.

The machine clock must come from a time service (NTP): a jump ahead of less than 24 hours moves the line immediately and shortens the 48-hour report window by that amount (F-T-052-478).

Fixed log words (at most once a minute each, no id, no count):
- `erase_waits_for_clock`: the clock moved back past 24 hours, or jumped ahead / the server was down for more than 24 hours. Check the host clock and time service; for a forward jump or long downtime, run `erase go-on`.
- `erase_late`: something is still there that should be gone: a chat 60 hours after its permanent end; with `all` also a friend request 60 hours after its expiry, consents or calls of a pair 60 hours after its end (not calls that only room work holds), or an account without `erased_at` 24 hours before its day (30 days after the closing). `erase check` says which (`late=`); look for `erase_failed` and at database load. With `off` it is never said.
- `erase_waits_for_room` (`all` only): a call that is due to be erased has been held for an hour or more by open room work (a room cleanup, a room being provisioned, a webhook not yet worked off). The hour counts from when that work was made or received, not from when the call became due. The call stays until the work is done: see "Operator recovery".
- `erase_failed`: a step failed and that pair, request or account moved to the end of its queue, or the job could not read or advance the erase line, or ask for what is due or late. If the warning persists, check the database.

Run the operator command from `projects/yaarian/services/backend` beside the server with the same environment. It prints counts and timestamps only, never names, text or ids. With the image, run `docker run --rm --network host --read-only --env-file server.env yaarian-backend:<tag> node dist/safety/erase/main.js check` (`dry-run` and `go-on` in the same way), using the same image as the running server.
`node dist/safety/erase/main.js check` (its first line has the database clock, the line, how far `go-on` would move it, due and late chats, sign-in hashes older than 25 h and the oldest age; then, for each kind of work, what is due, what is late as for the log word, the calls a room has held for an hour or more and the oldest age in hours, the accounts by the day on which they are due to be finished, and `result=ok|late`; exits 1 if a chat or an account is late, an old hash remains or the line row is missing, and with `ERASING=all` also if a friend request, a consent or a call is late), `dry-run` (all that the mode `all` would find due now, kind by kind, counted to where its next turn puts the line; a turn takes up at most 500 pairs, requests or accounts of each kind, each pair with all its messages, consents and calls as far as the time goes; it works for about ten seconds and finishes the step it has begun; a turn starts each minute unless the one before is still running, so a big backlog can take several turns; `held=` are the due calls that are left for now, because they are not over or their room still holds them; `after_the_others` are friendship rows and accounts that wait for an earlier step, and whether each can then go is not asked; nor does it count what becomes due later, or the sign-in hashes, invitation codes, due stored files with their bytes and old day counters of the small clean; while the loop waits for the clock it erases nothing, and `dry-run` says `status=erase_waits_for_clock` with `now=nothing` and exits 1: for `clock_behind` without counts, for `clock_ahead` with counts below `after_go_on:`, which are all that is due once `go-on --yes` has moved the line and can take the loop several turns; without the line row it says `reason=missing_line` and exits 1). Both read one read-only snapshot, print counts, fixed words and times only, show the `ERASING` of their own environment (not a `dry-run` that answers without counts), and end in `erase_timed_out` (exit 1) if they cannot read in 60 s. Then `go-on` (previews clock, line, and move; does nothing without `--yes`), `go-on --yes` (allows a forward jump past 24 hours; **compare `clock=` with a second clock first** — if the database clock is wrong and too far ahead, moving the line makes every chat that ended for good, even an hour ago, due at once, so `ERASING=chats` erases it for good within minutes and reports about it are refused; afterwards the line **never moves back**, so erasing stalls and ended-chat reports are refused until the real clock catches up). With `ERASING=all` the same holds for the rest: friend requests, the consents and calls of ended pairs and the profiles of closed accounts are due early and gone for good.

## Safety and privacy

Profile and intro catalog values come from checked-in lists. The small handle moderation list catches selected obvious names and places. It misses variations and other personal information. Reports accept the shared length-bounded text for moderator review, including names and places. Accepted friends can share contact details in chat.

An internal preservation operation sets the retention floor to 365 days from preservation. The cleanup job deletes expired ordinary reports. It never deletes preserved rows, even when their retain-until timestamp has passed. A database trigger also rejects direct deletion of preserved rows. There is no recording path.

What staff decide about a report is kept on it (migration 037): when it was first opened, when and by whom it was closed, the `outcome` (one of six words) and a free `note` of up to 500 characters. All of it is deleted with its report; nothing of it changes how long a report is kept. `staff_log` is a separate table of staff acts: number, database time, staff name, action, and either a report id or an account id, never both, so that it does not go on saying who was reported. It has no free text and no line of it is ever deleted; how long it may stay is not yet decided. The database refuses `UPDATE`, `DELETE` and `TRUNCATE` on it, but the server's own connection owns the table, so whoever holds that connection can take the triggers away. A gap in its numbers is normal (a decision that was rolled back). A server older than 037 goes on storing and deleting reports, and reads and writes none of this. The staff command (above) writes it through `src/staff/store.ts`.

A practice request that led to no call is deleted 24 hours after it ended (`TALK_REQUEST_RETENTION_HOURS`, 24 to 48), by the maintenance pass; a failure there is logged as `talk_delete_failed`. A report that somebody sends is kept as before, as described here.

A report about a chat message keeps a copy of that message's text and sent time (`reports.evidence_text`, `reports.evidence_sent_at`), taken when the report is filed, and of no other message. The copy lives and is deleted with its report. No endpoint, event, push or application log line carries it. A PostgreSQL server log can print a row that fails a constraint, message text included, so treat that log as sensitive. Statement and duration logging also print bound values, which include message text and report notes: with the PostgreSQL 16 default `log_parameter_max_length = -1`, `log_statement`, `log_min_duration_statement`, `log_min_duration_sample` and `log_transaction_sample_rate` each do so when turned on. In production set `log_parameter_max_length = 0`, so that none of them prints parameters, and keep `log_parameter_max_length_on_error` at its default `0`. These settings were checked on PostgreSQL 16.16. They do not remove the failing row from the constraint error. For the file tables such a row would show the start of a file's content too; the file store cannot cause one, because it checks kind, size and upload key before it writes, leaves a taken key to `ON CONFLICT DO NOTHING`, and no rule on `file_bytes` reads the content.

A report about a call also keeps the call's kind, time, whether it was answered and who called. Deleting a call writes those facts to its reports.

Application output contains only a method, registered path pattern or `unknown`, status, duration, and fixed error codes, and at the start the commit and the warnings (see "Settings"). Startup failure exits with code 1 and emits one fixed line on stderr: `startup_failed`, `deploy_env_required`, `invitation_setting_required`, `friend_calls_setting_required`, `friend_calls_need_livekit`, `erasing_setting_required`, `files_limit_setting_required`, `files_not_built`, `redis_unreachable`, `port_in_use` (another program holds `PORT` or `LIVEKIT_WEBHOOK_PORT`), or, from the consent era barrier, `consent_era_behind` or `consent_era_blocked` (see "Restoring from a backup").

### Consent v3 reply timing (W5)

This applies to the v3 consent routes only (`GET`, `PUT`, and `POST .../confirm` on `/v3/friendships/:id/call-consent`), which are mounted only when `CONSENT_V3_ENABLED` is on.

A user must not be able to infer the friend's private toggle from how long a reply takes. Replies, errors included (including errors Fastify answers before the handler runs), are released 2 seconds after the request arrives, after the transaction has finished. Each route runs inside that 2-second ingress budget (with a 1.5-second statement cap and a 1-second lock cap, capped further by the time remaining); work that runs out of its budget answers 503 (`internal`) and is rolled back, except that a `COMMIT` cut off by a driver timeout has an unknown outcome, so a client must re-read its state after a 503. For `PUT`, the writer's `consent.updated` echo is queued after commit and after the release.

Receipts issued by these routes expire 60 seconds after request arrival. A `confirm` whose receipt expires at or before the scheduled release answers 410 (`receipt_expired`).

**Accepted limit (D-195, F-T-030-1242).** Because the 2-second clock starts before the request body is read, if a client takes longer than 2 seconds to upload its own request body, the reply goes out after the body has arrived, so later than 2 seconds. This depends only on the sender's connection and reveals nothing about the friend's toggle or the server's state.
