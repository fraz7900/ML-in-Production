# Yaarian T-051 A3 review notes at f6128ce2

## 1. Versions

D-496 and D-501, plus deletion in 692e4ba3. These are decisions of the version hook only. Authentication, suspension, feature flags and action rules still apply. The joined client-version tests exercised the real route inventory with v3 enabled. No missing protective route found.

| Method and route, under /v1 unless qualified | Older client |
| --- | --- |
| GET /catalog | 403 version check, public for a supported client |
| POST /accounts | 403 even on retry |
| GET /me/profile, PUT /me/profile | Read allowed, update 403 |
| GET /discovery, GET /profiles/:accountId | Discovery 403, individual read allowed |
| GET /friend-requests, POST /friend-requests | Read allowed, create 403 |
| POST /friend-requests/:id/actions | Allowed, including acceptance |
| GET /friendships | Allowed |
| GET /friendships/:id/messages, POST /friendships/:id/messages | Read allowed, send 403 |
| GET and PUT /friendships/:id/call-consent in v1, v2 and enabled v3 | Allowed, both switch directions |
| POST /friendships/:id/call-consent/confirm in v2 and enabled v3 | Allowed |
| GET and PUT /me/call-settings, GET and PUT /me/practice | Allowed, both switch directions |
| GET /talk-requests and GET /talk-requests/:id | Allowed |
| POST /talk-requests | 403 |
| POST /talk-requests/:id/actions | Allowed, including acceptance which can create a call |
| POST /calls | 403 |
| GET /calls/:callId, POST /calls/:callId/actions and POST /calls/:callId/token | Allowed, including accepting a ring |
| POST /blocks and POST /reports | Allowed |
| GET /account/status and DELETE /account | Allowed |
| POST /session/renew and DELETE /session | Allowed |
| GET /events | No version required |

The action exceptions are intentional in H12a point 3. The mobile app has to suppress starts. D-516's server switch for friend calls is separate and absent at this joined head. Health, readiness and the internal webhook are outside the versioned API.

## 2. Connections

The installed Fastify sets the HTTP request timeout. Node 24.21.0 reads that and the header timeout on a one-second scan. The 30 s covers receipt, so a full 1 MiB needs about 35 kB/s. Ordinary payloads are much smaller, but a train losing connectivity can still see 408 or a lost request. Consent has its own earlier 2 s ingress budget. Ordinary idle reuse is governed by keep-alive, not the 30 s receipt timer. A watcher should make complete GET requests, not just open a socket.

The plugin constructs a response, assigns the socket and calls routing. An overlap with an outstanding reply is deliberately closed. A proxy should dedicate a connection to an upgrade. The upgrade timeout is 10 s of inactivity, not a wall-clock deadline. ws currently disables it upon success. A silent established socket is expected. The tests cover reuse, active slow output, release, one dispatch path, a real idle WebSocket, and a shortened receipt timeout. They do not guarantee compatibility on runtime upgrades. Re-run on the actual pinned image after Node, Fastify, plugin or ws changes. Check dispatch on an overlap, the production durations and delayed sign-in. Findings 311, 321, 327.

## 3. Shutdown from the phone

Stop admitting traffic first. Fastify closes routes and later requests can get 503. The public cutoff at 30 s ends remaining tracked HTTP sockets. Node may retire completed responses sooner. WebSockets, internal webhook, jobs and pool shutdown have separate lifetimes. Allow 60 s per the README, track forced exits and investigate overruns. See finding 326 for an outstanding subscription lease. The independent webhook issue is F-T-051-141.

A socket going away does not prove rollback. A process exit before commit rolls back open transactions. A commit can survive a missing reply. In-memory event and push hints may disappear, so refresh state on reconnect.

| Operation | If the answer was lost |
| --- | --- |
| Message | Re-read recent messages. A retry creates a new ID and can duplicate the message. |
| Registration | Account and invitation claim commit together. Same install can register again without another code if the account lives. This can replace an unused account and issue a new key, or require confirmation for a used one. It does not replay the lost token. |
| Deletion | The closing and erasure record persist together. Same sign-in can repeat DELETE for 24 h for the original eraseBy. Closing is not immediate content erasure. Verify the erasure job separately. |
| Block | Repeat is safe. Stored block survives delayed room cleanup. A skipped call row needs the end loop when service resumes. |
| Report | A committed report retains evidence. No receipt lookup or deduplication key here. A new submission can duplicate it. |

## 4. Watcher interpretation

Before startup finishes neither endpoint listens. During drain expect 503 or no connection. GET /healthz (and /health) only establishes that this HTTP process can answer. GET /readyz uses the startup migration flag, a separate single Postgres connection and Redis PING. Cache age up to one second from completion. A dedicated pool can be fine while user pools are saturated. Observe transitions and actual write errors separately. Do not restart a live process solely because dependencies are restarting.

- Redis restart can briefly leave a cached 200, then 503 and recovery on a fresh check. An outage between checks may never appear. PING does not exercise the limiter's writes or verify that earlier counters survived.
- Full disk can leave the read and PING succeeding. Watch disk space, inodes, persistence and actual write failures independently.
- A read-only transaction on the probe session returns 503 after H1c f78369ff. A setting affecting new sessions can differ from an existing probe session. Off alone proves neither disk nor permission to write.
- Wall clock steps do not shift performance.now cache age. They can affect stored expiry times without changing readiness. An event-loop pause is different. Finding 331 reproduced a late success and reuse of an expired check. Monitor clock offset and scheduling delay separately.

## 5. Image and release ownership

The inspected first-test-2 revision is 819bb174, later than the joined or slice heads. Its runtime metadata and history alone cannot establish the bytes in the image. For a release, bind the approved source revision, platform, base digest, build output and final image ID together. Compare SQL manifests with the checkout, rehearse migration and restore on representative synthetic data, verify rollback compatibility, run the built image under actual resource and filesystem restrictions, exercise the proxy, reconnect, graceful stop and recovery, and verify production settings including the call switch. Verify the operator's deletion and report retention jobs. No base refresh notifier was apparent in this checkout. Assign a release owner to review Node and Debian notices regularly, compare the approved digest, and arrange review, rebuild and smoke testing after any approved refresh. Findings 336 and 337.

## 6. H3 checklist for the API origin

- Terminate HTTPS/WSS for the intended hostname. Only proxy intended versioned API routes to the loopback API listener. Keep /readyz machine-only. Keep /health and /healthz local unless separately required. Never publish /internal/livekit or its separate listener, database, Redis, staff or admin interfaces. LiveKit signaling is separate.
- Preserve method, path, query for ordinary API reads, JSON body, status, exact refusal bodies, Cache-Control and the Existing-Account response header. Preserve Authorization, Client-Version, Invitation-Code, Close-Account, consent-writer, Accept and Content-Type. Do not choose one of duplicate version headers. Do not cache responses, translate refusals into sign-out, add error fields or automatically replay writes.
- Use HTTP/1.1 upgrade only for GET /v1/events, with its own upstream connection, Upgrade and Connection semantics, WebSocket negotiation including both offered subprotocol values and the single selected protocol on return. No query credentials. Do not require Client-Version here. Permit long silent sessions, no application heartbeat messages. Do not forward hop-by-hop headers on ordinary requests.
- Keep addresses and forwarded identity out of the backend and logs. Apply per-address admission locally with ephemeral counters, especially registration ahead of the shared 120/min limit. Bound concurrent connections and handshakes, allow ordinary reconnect bursts, preserve access to protective actions. Do not log raw paths, query strings, headers, bodies, IPs, device strings, tokens or subprotocols in access, error or trace output. Use fixed route names, statuses and timing.
- Bound upstream request headers to Node's effective limit (16 KiB locally), bodies to 1 MiB, header and upload time to the 30 s budget, and stalled downstream output separately. Allow legitimate handler time including the consent delay and room cleanup. A 60 s stalled-output limit is a proposal for HTTP, not a WebSocket idle limit. Retire idle upstream connections before the backend does. Use local readiness with a timeout above 1 s and failure/recovery thresholds, drain before restart, allow 60 s for process exit. Test these choices through H3 before exposure.

## Evidence scope

Existing tests selected with one worker on the dedicated A3 database and Redis passed 20 and excluded three connection interruption cases. The timed readiness unit and ordinary events graceful-close check failed as recorded. No production outage, raw request generation, forced disconnection, process signal, image build, live proxy, phone, LiveKit call or full suite. No independent migration race or crash verification. The A3 test database was dropped and its absence confirmed.
