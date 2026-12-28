# Cap public REST request bodies at 16 KiB

F-T-056-61 (MINOR, pre-existing). The public server took a body of up to 1 MiB on every route (Fastify's default) and read it whole before asking who was calling. It now returns `413 {"error":"bad_request"}` when its body parser detects more than 16,384 bytes. The version check still runs before parsing. The LiveKit listener keeps its separate 64 KiB limit.

## What changed

- `services/backend/src/app.ts`: one constant, `PUBLIC_BODY_LIMIT_BYTES`, passed as the server's `bodyLimit`; the comment at `REQUEST_TIMEOUT_MS` no longer names 1 MiB.
- `services/backend/README.md`: one sentence.
- `services/backend/src/app-body-limit.test.ts` (new): every body-capable route from the server's own `onRoute` list has the limit; 16,384 bytes reach the route and 16,385 give 413, with a length and chunked, before the body ends, with no handler, database connection or rate limit used; the longest message, report and bio still pass fully escaped.

115 added lines. No package, contract or migration change.

## Results at `0f32ac3d`

| Check | Result |
| --- | --- |
| `app-body-limit.test.ts` | 4 passed |
| `src/app*`, `src/webhook*`, `src/lock-sites*` and every test naming `bodyLimit`, 413 or `REQUEST_TIMEOUT_MS` | 28 files passed, 1 skipped; 655 tests passed, 7 skipped |
| `npm run typecheck` | passed |
| `npm run lint` | passed |

The skipped file is `webhook-stack.test.ts`, which runs only with `YAARIAN_WEBHOOK_STACK` set.

Not run: the whole backend suite (the orchestrator runs it), the end-to-end scripts, and the webhook stack suite.

## Planted faults

| Fault | Red test | Message |
| --- | --- | --- |
| Limit at 1 MiB | applies the 16 KiB limit to every registered body-capable route | `POST /v1/accounts: expected 1048576 to be 16384` |
| Limit at 8 KiB | enforces the byte boundary with content-length before EOF and sign-in | `expected 413 to be 200` |
| Limit on one route only (`POST /v1/accounts`), no server limit | applies the 16 KiB limit to every registered body-capable route | `POST /v1/session/renew: expected 1048576 to be 16384` |

The route test reads each limit as the route is registered. It sees the server limit and a route's own `bodyLimit` option, but not a limit that a later `onRoute` hook would set.

## Request sizes at the pinned base

The table uses compact JSON with maximal shared-schema strings and arrays, and all compatible optional fields present. Every string value and property name is written as `\uXXXX` for each UTF-16 code unit. A supplementary character uses a pair, or 12 bytes. `ChatText` and `Report.text` count UTF-16 units after trimming. The mobile API serializes the parsed data, so discarded surrounding whitespace never goes on the wire. Raw JSON can contain arbitrary formatting whitespace, and redundant numeric spelling can also add bytes. The server measures the complete wire body.

| Request schema | Maximum compact JSON with full string escaping (bytes) | Wire use |
| --- | ---: | --- |
| `RegisterRequest` | 879 | Account registration. Invitation and close-account values are headers. |
| `ProfileUpdate` | 4,118 | Own profile, including 10 interests, five languages and a 160-code-point bio. Shared slug bounds are wider than the catalog. |
| `FriendRequestCreate` | 883 | Friend request with the longest interest-based prompt and interest slug. |
| `FriendRequestAction` | 559 | Friend request action. |
| `SendChatMessage` | 6,523 | Chat message with 1,000 UTF-16 units. |
| `CallConsentUpdate` | 544 | v1 and v2 consent writes. |
| `CallConsentConfirm` | 2,125 | v2 and v3 consent confirmations. |
| `OrderedConsentUpdate` | 1,186 | v3 consent write. |
| `CallSettingsUpdate` | 319 | Call settings with quiet hours. |
| `CallRequest` | 493 | Friend call start. |
| `CallAction` | 541 | Friend call action. |
| `Block` | 475 | Account block. |
| `Report` | 7,249 | Chat report with message ID and 1,000 UTF-16 units of text. |
| `TalkRequestCreate` | 1,045 | Practice request. |
| `TalkRequestAction` | 559 | Practice request action. |
| `PracticeSettings` | 70 | Practice settings. |
| `RoomTokenRequest` | 457 | Shared shape only. The current token route takes the ID from the path and requires an empty body. |
| `DiscoveryQuery` | 0 | GET query. The app request target reaches 786 bytes with all filters and the largest schema-allowed cursor. |
| Routes with no request body | 0 | Reads, session renewal, sign-out, account deletion, and room token issuance. No mobile push-token upload route exists. |

🤖 Generated with [Claude Code](https://claude.com/claude-code)
