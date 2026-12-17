# Yaarian Milestone 1 backend

From `projects/yaarian`:

```sh
docker compose -f infra/docker-compose.yml up -d --wait
npm run build:shared
npm run seed:m1
npm run dev -w @yaarian/backend
npm run typecheck && npm run lint && npm run test:m1
```

The server applies the SQL migrations on startup. The seed command adds 32 pseudonymous, discovery-only accounts and can be run again. Set `DEPLOY_ENV` to `development`, `test`, `staging`, or `production`. It defaults to `production` or `test` when `NODE_ENV` has that value and to `development` otherwise. Staging and production require explicit service configuration and a `wss://` LiveKit origin with a DNS hostname. Development and test also allow loopback `ws://`, including the Compose default `ws://localhost:7880`. Tests use their own schemas inside `yaarian_t009_test` and separate Redis key prefixes. Set `YAARIAN_DB_TESTS=0` to skip suites that require the Compose services.

## HTTP and signaling

REST uses the authorization bearer header. Send the complete shared request object, including any ID also present in the URL. Registration issues one 30-day session per successful install registration. The database stores the session digest. Accounts appear in profile reads and discovery after setting their interests and languages. Discovery accepts repeated `interests` and `languages` query keys and a server-issued cursor. The cursor authenticates the position, viewer, and sorted, deduplicated filters. Production requires a dedicated `DISCOVERY_CURSOR_SECRET`.

| Method | Path | Response |
| --- | --- | --- |
| GET | `/health`, `/healthz` | Health status |
| POST | `/v1/accounts` | Registration and session |
| GET | `/v1/catalog` | Public interest and language lists |
| GET, PUT | `/v1/me/profile` | Own profile, with only interests and languages accepted on PUT |
| GET | `/v1/profiles/:accountId` | Visible profile |
| GET | `/v1/discovery` | Filtered profile page |
| GET, POST | `/v1/friend-requests` | Up to 200 requests in `items`, or the created request |
| POST | `/v1/friend-requests/:id/actions` | Updated request |
| GET | `/v1/friendships` | Up to 200 active friendships in `items` |
| GET, POST | `/v1/friendships/:id/messages` | Latest 200 messages in `items`, oldest first, or the created message |
| GET, PUT | `/v1/friendships/:id/call-consent` | Viewer consent projection |
| GET, PUT | `/v1/me/call-settings` | Own call settings |
| POST | `/v1/calls` | Ringing call |
| GET | `/v1/calls/:callId` | Current call state |
| POST | `/v1/calls/:callId/actions` | Updated call |
| POST | `/v1/calls/:callId/token` | LiveKit token and origin. Send an empty request. |
| POST | `/v1/reports`, `/v1/blocks` | Empty 204 response |

Connect to `GET /v1/events` with `["yaarian.v1", sessionToken]`. The handshake selects `yaarian.v1`. The server checks the session and the event's delivery conditions in a short transaction before each shared `ServerEvent` frame. It checks deadlines after lock waits. An expiry timer and PostgreSQL revocation notifications also close idle sockets. Push dispatch is injectable. The default server delivers WebSocket events to its local sessions and has no external device push provider configured. Post-commit delivery uses a best-effort FIFO queue of up to 256 actions, including the active action. It drops new actions when full. HTTP replies can complete while delivery is pending. Clients can recover state through the REST reads.

Postgres serializes pair state transitions and token issuance with ordered account row locks. Redis applies a shared 120-attempt registration budget and a five-attempt per-install budget each minute, after schema and handle validation. The global budget also limits legitimate registrations during a burst. An install ID is client-generated and can be rotated. No IP is used for registration throttling.

The Compose LiveKit service sets `room.auto_create: false` through `LIVEKIT_CONFIG`. Apply the same admission setting in deployed LiveKit. The backend provisions a two-participant room after acceptance commits. Before minting, it checks the room and repairs it if LiveKit evicted it. The JWT expiry is at most the call deadline and the configured `LIVEKIT_TOKEN_TTL_SECONDS` (1–60, default 60). `CALL_MAX_DURATION_MINUTES` defaults to 120. The backend retires over-age accepted calls and replaces an empty accepted call when either friend rings again. The integration suite verifies that LiveKit refuses a valid room-scoped JWT when the room is absent.

End, block, and expiry enqueue cleanup in the same transaction as the call state change. Cleanup attempts both participant removals, deletes the room, and confirms absence. An already-issued JWT may still be admitted during a LiveKit control-plane outage until its expiry (at most 60 seconds) or a successful cleanup retry, whichever comes first. The backend commits the application state, returns 503 while teardown is unconfirmed, and retries with backoff. It emits one fixed-code `room_cleanup_stuck` warning per cleanup when either `ROOM_CLEANUP_ALERT_ATTEMPTS` (default 5) or `ROOM_CLEANUP_ALERT_AGE_SECONDS` (default 60) is reached.

Each CreateRoom carries the opaque nonce of a committed provisioning attempt. A successful response or a room probe matching that nonce proves the request arrived. The backend sends each attempt once. Configure intermediaries to forward each CreateRoom at most once. Ambiguous outcomes stay pending until their outcome can be proved, even if the room is currently absent. A process crash before sending or eviction before the nonce can be observed can require operator resolution. Cleanup stays queued until provisioning settles and the room service confirms absence.

## Safety and privacy

Profile and intro catalog values come from checked-in lists. The small handle moderation list catches selected obvious names and places. It misses variations and other personal information. Reports accept the shared length-bounded text for moderator review, including names and places. Accepted friends can share contact details in chat.

An internal preservation operation sets the retention floor to 365 days from preservation. The cleanup job deletes expired ordinary reports. It never deletes preserved rows, even when their retain-until timestamp has passed. A database trigger also rejects direct deletion of preserved rows. There is no recording path.

Application output contains only a method, registered path pattern or `unknown`, status, duration, and fixed error codes. Startup failure exits with code 1 and emits the fixed `startup_failed` line on stderr.
