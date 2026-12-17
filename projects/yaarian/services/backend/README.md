# Yaarian Milestone 1 backend

From `projects/yaarian`:

```sh
docker compose -f infra/docker-compose.yml up -d --wait
npm run build:shared
npm run seed:m1
npm run dev -w @yaarian/backend
npm run typecheck && npm run lint && npm run test:m1
```

The server applies the SQL migrations on startup. The seed command adds 32 pseudonymous, discovery-only accounts and can be run again. Production requires explicit Postgres, Redis, and LiveKit configuration. Local defaults match the Compose services, with LiveKit exposed as `ws://localhost:7880`. Tests use their own schemas inside `yaarian_t009_test` and separate Redis key prefixes. Set `YAARIAN_DB_TESTS=0` to skip suites that require the Compose services.

## HTTP and signaling

REST uses the authorization bearer header. Send the complete shared request object, including any ID also present in the URL. Registration issues one 30-day session per successful install registration. The database stores the session digest. Accounts appear in profile reads and discovery after setting their interests and languages. Discovery accepts repeated `interests` and `languages` query keys and a server-issued cursor. Results require overlap in each selected category.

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

Connect to `GET /v1/events` with the session token as the single WebSocket subprotocol. The server validates and selects that value during the handshake, then sends shared `ServerEvent` frames. It closes sessions when their credentials expire or are revoked. Push dispatch is injectable. The default server delivers WebSocket events to its local sessions and has no external device push provider configured. Delivery after commit is best effort. Clients can recover state through the REST reads.

Postgres serializes pair state transitions and token issuance with ordered account row locks. Redis enforces one-minute rate limits by operation and session account or registration install ID. Ring expiry is enforced on reads and writes and by a background sweep. When a call ends, the backend requests room deletion with bounded retries. A LiveKit JWT already issued to a client remains a signed credential until its expiry, up to ten minutes. The backend gates every new mint and room deletion disconnects participants from an existing room.

## Safety and privacy

Profile and intro catalog values come from checked-in lists. The small handle and report moderation list catches selected obvious names and places. It misses variations and other personal information. Accepted friends can share contact details in chat.

An internal preservation operation sets the retention floor to 365 days from preservation. The cleanup job deletes expired ordinary reports. It never deletes preserved rows, even when their retain-until timestamp has passed. There is no recording path.

Application output contains only a method, registered path pattern or `unknown`, status, duration, and fixed error codes. Startup failure exits with code 1 and emits the fixed `startup_failed` line on stderr.
