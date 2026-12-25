# Astra A2 at f6128ce2

All six slices pass. See the six JSON records for the per-head assessments. Paths below are relative to projects/yaarian/services/backend unless specified.

## 1. Contract and app

- In packages/shared/src/account-status.ts lines 4–10 and deletion.ts lines 8–19, limit universal statements about HTTP status to well-formed requests requiring a sign-in that reached the account check. The version check comes first. Public routes and the internal webhook have different rules. The account-specific signal is the pair of HTTP status and error word. A 403 alone does not mean a suspension. A later inconclusive check can be 503. Deleting during a suspension ends sign-ins, so a retained status does not imply a usable sign-in.
- A sign-out leaves friendships and access by connected people intact (db.ts shownSql). It is a poor comparison for a suspension. Nobody gets the private reason from these routes. The app must handle new reason words separately from the strict server schema. The server at this head has no timed lift. Even an end far in the past can still read suspended until staff act. Keep D-491 in force.
- Closed for good is true of access after successful deletion. The stored status can still be suspended or banned. A live call ends in the database, with media cleanup subject to D-004. Former participants can see historical interactions. No eraser is running. The date is exactly 720 hours after the database records the request, slightly later than the literal tap if it waited. The 24 hours for the repeat start at that same database instant, before commit. Hash lookup expiry is separate from physical removal.
- The app must distinguish clearing after confirmed deletion from forgetting an ended sign-in without claiming success. A 429 says nothing about a prior attempt. A 503 is inconclusive even on the first attempt. As in the prior review, only a 200 or 401 is conclusive for that attempt. A restart loses the pending question. The 30-second rule is an app convention, not a guarantee on the arrival of requests still outside the server.
- apps/mobile/src/viewmodel/deletionTexts.ts says reports stay for a limited time and that what was in the account is erased by a date. Preserved reports have no automatic end. New reports can start retention later. The copy omits the reserved handle, staff history, backups, old interaction references and the distinction between disappearance in the live app and copies already delivered. The app displays a local date, with UTC date fallback. The server makes no promise to remove a recipient's copies. This is a product wording assessment.

## 2. Inventory after commit

These are logical records. Postgres operators and services with database access can read the retained rows. Ordinary clients have only the projections listed. There is no staff report reader in this joined tree. The inventory follows migrations 001–038 and the write paths, not a production storage audit.

| Store | Retained data and readers |
|---|---|
| accounts | ID, lock sequence, handle, profile and settings, age and terms, client version, email confirmation time if present, creation, closure, line and moderation fields. Active deletion clears install_hash. A suspended or banned row retains it and its bar until lift. No profile read by peers. Handle uniqueness still affects registration. |
| sessions, account_erasures | All session rows removed. Erasure row has ID, request and due times, requesting sign-in digest and expiry. The requesting installation can repeat DELETE for the receipt for 24 hours. No scheduled purge yet. |
| blocks, call_kind_restrictions | Directed pairs and restrictions including ends remain for server decisions. No public block list. D-509 applies to a new registration after deletion. |
| friend_requests, friendships, messages | Pending requests end. Past rows with party IDs, prompts, dates and statuses remain in the visible party's request history, subject to held filtering and the 200 limit. Friendship rows, counters, timestamps and message texts remain. Friends lose list and chat access, but a message already seen can still be reported. |
| consents, consent_owners, consent_writers, consent_ops, pair_notice | Per-friend switches, receipt and ordering state, stamps and notice bookkeeping remain where present. Internal only once the friendship is unavailable. A block removes consents and stamps removal on the friendship. Deletion hides by account status. |
| talk_requests | Parties, prompt, language, key and state. Direct reads of previously shown requests by ID survive. Open list drops closed ones. Requests without a call normally expire from storage 24–48 hours after ending. Accepted bindings remain. |
| calls, call_refs, call_participants, call_attendance | Call and party IDs, friendship or request reference, states, times, room data, accepting-session marker, participant mapping and attendance if recorded. The other participant can still read the ended call by ID and file a report. The marker is not exposed on an ended call. No audio recording. |
| room_cleanup, room_provisioning, livekit_inbox, livekit_sweep_cursor | Pending deletion, repair and webhook work, room and participant identifiers, last room name. Reconciliation staff and workers only. Completed inbox rows clear targets. room_reconciliation is a view. Uncertain work must survive until reconciled. |
| reports, staff_log | Reports by and about the person with text, message evidence, references, retention and staff disposition. Server and authorized staff, no public evidence read. Default 30 days from filing. Preservation has a floor of 365 days and no automatic deletion. Immutable staff acts contain account ID or report ID separately per D-498, staff identifier, action, time and applicable reason and end. No staff_log entry for self-deletion. |
| Other tables | invitations contains no account mapping and successful registration consumes the code. consent_era, call_kind_switches and schema_migrations are global. Test harness bookkeeping is outside product data. |
| Redis | Rate counters keyed by operation and hashed subject, normally 60 seconds, accountDeletion 3600 seconds from first increment. Server and cache operators only. No account content or session store there. |
| Process and queues | In-flight request and response objects, admission buckets, weak maps, revocation subscriptions, database notifications, socket listeners, pending per-recipient events, push callbacks, room watches, refusal deduplication and removal retries can outlive commit. Session removal triggers socket closure. These are volatile, with no durable push outbox. Already sent hints may remain on recipient devices. No production push provider is wired at this head. |
| Logs, copies and LiveKit | Ordinary application log has route, method, status, duration and fixed codes. A successful DELETE reveals the type of act, without an account ID. Database error logs can contain failing rows, and statement logging can include values. WAL, freed pages, replicas or backups if present require operations controls. LiveKit handles opaque room and participant identifiers and live media until cleanup. Operators and connected participants may observe room closure. No provider storage, encryption, backup rotation or real media timing was audited. |

## 3. What E6 needs

1. Keep account_erasures as the authoritative tombstone through every remaining suspension and ban. A lift checks it to choose permanent closure. Removing it on day 30 while the bar is live would let a later lift reactivate the row. Clearing the retry columns is independent. Add completion and retry tracking, an overdue check and a restore-safe deletion record before restoring older backups. A deadline alone cannot demonstrate completion.
2. Start with account_id itself, including a first suspended account with null line_id, and include closed predecessors by non-null line_id. Also scan closed_at for replacement-only closures due earlier or with no deletion row. Do not erase a living successor because an older row is due. A new registration after deletion has a separate line. No retained installation link for an active deletion exists to reconstruct cross-line history later. Decide any required E5 marks before clearing that link, under D-506 and D-509. Keep invitations required.
3. Resolve both parties in chats, requests and calls. Retain report references and copied evidence per their own clocks and serialize with new reports and preservation. A real report filed after deletion returned 204. A preserved report blocked removal of its message with SQLSTATE 23503 even with the evidence copy. Migration 025 did not detach reports.message_id. Provide an independent reference or equivalent migration before erasing source messages. Verify legacy evidence first. Calls already have call_refs. Keep only necessary referential anchors. Process attendance and participant rows, room work, calls and accepted request bindings in dependency order. Do not discard unresolved cleanup records on a timer.
4. Protect incoming and outgoing blocks and restrictions for surviving accounts and replacement lines. The old directed rows exist. E5 marks and a retention rule for them are missing. A new account after deletion inherits none today. Preserve the current bar, reason, end and phone linkage until lawful product release by lift. Staff readers need the resolved account's erasure flag alongside the restriction, even when a report names an earlier ID. Keep the two D-498 log categories separate.
5. Define the handle release horizon, treatment of old shared history and the retention of the erasure record itself. A new report or unresolved room work may outlast the date. The current system lacks a verified restore process and an E6 completion mechanism. No need to store a new copy of chat content for E6.

## 4. Other people

Filtering by active status and block precedes discovery sorting and LIMIT. In joined.mts two viewers with saved cursors got the same remaining IDs in pages of 2 and 1. Friendship filtering also precedes its limit. Requests are ordered by creation, not by the reason they ended. Held ones stay hidden from the recipient. Talk counts include both kinds of withdrawal in the same way. There is no server unread counter here. Both a block and a deletion keep a handle taken now. A separate unaffected viewer can still see a visible active profile after a pairwise block. No global equivalence across viewers or across later handle release is possible.

After call.ended with hangup, End returned 200 in all 12 runs. With a 250 ms media stand-in and the maintenance loop running, the WebSocket comparison measured 8, 8, 10, 5, 7, 7 ms for block and 145, 265, 276, 266, 5, 279 ms for deletion. This is a residual difference in when cleanup begins. It does not uniquely identify deletion. D-514 and 16950537 cover the older status difference. Reports and blocks remain possible by ID. After E6, disappearing references or a freed handle may make the distinction visible.

## 5. Orders

Deletion takes the exclusive account key, checks an earlier receipt, rechecks the sign-in, deletes sessions, closes an active account or retains a barred row, writes the receipt, ends friend and talk requests in ID order and finally waits for a live call under the transaction budget. Registration takes the global replacement key when replacing, then the account key and rechecks the installation. It restarts after a competing closure. If replacement wins, the old deletion gets 401. If deletion wins, the phone must register from scratch. Two deletions under one key produce one act. Only the initiating sign-in can repeat the receipt. Staff follow the account key and any successor, and lift checks the resolved erasure.

The prior own.probe.test.ts names sign-out in its concurrent test but the Promise.all contains deletions and renewals only. order.mts queued actual sign-out and deletion at the same session row in both orders. Both already admitted requests completed, 204 and 200, with the account closed. The sign-out-first waiter can finish after deletion already checked the sign-in and before deletion obtains its session write lock. The requests overlap. A completed sign-out before a new deletion gives 401. No promise assigns priority to concurrent taps.

joined.mts observed one then two account key waiters. Both orders of lift and deletion left the account closed and phone freed. A change from a timed suspension to indefinite after deletion worked as clarified by the owner. The first end remained in staff_log, the new end was null, the account stayed unavailable, and lift permanently closed it. No reader at this head displays the distinction. A reader should show that the person deleted the account and only a phone restriction is being changed. See D-515 for the separate reader work.

## 6. Route matrix

Well-formed requests to mounted routes, current version unless indicated. Paths without a version below use /v1. Pass means the account check admits normal route processing, including ordinary validation, business errors and 429. Barred covers suspended, including past-due until lifted, and banned. Ended covers missing, expired, signed out, closed and all deleted sign-ins, including when the stored row remains barred. Old means below a configured minimum or missing a valid version. Same means use the account columns. Old refusal is 403 client_too_old before the sign-in check.

| Method and path | Active | Barred | Ended | Old | Additional 503 or conditions |
|---|---|---|---|---|---|
| GET /health, /healthz | 200 | 200 | 200 | Same | None from account |
| GET /readyz | 200 | 200 | 200 | Same | 503 not_ready on readiness failure |
| GET /catalog | 200 | 200 | 200 | Old refusal | Public |
| POST /accounts | Registration or replacement | 403 suspended for same retained installation | Fresh if freed | Old refusal | Registration and rate services. 403 invitation_required for missing required code. No session check. |
| GET /account/status | 200 active | 200 with details | 401 | Same | Rate service |
| POST /session/renew | 200 | 200 | 401 | Same | Rate service |
| DELETE /session | 204 | 204 | 401 | Same | Concurrent sign-out can also finish 204 |
| DELETE /account | 200 | 200 | 401 except requesting sign-in within 24 h gets 200 | Same | Rate service or 5 s transaction. Receipt survives a limiter refusal. |
| GET /me/profile, /friendships, /friend-requests, /friendships/:id/messages | Pass | 403 suspended | 401 | Same | Common checks |
| GET /profiles/:accountId | Pass | 403 suspended | 401 | Same | Rate service |
| GET /discovery | Pass | 403 suspended | 401 | Old refusal | Rate service |
| PUT /me/profile | Pass | 403 suspended | 401 | Old refusal | Common checks |
| POST /friend-requests, /friendships/:id/messages | Pass | 403 suspended | 401 | Old refusal | Rate service |
| POST /friend-requests/:id/actions | Pass | 403 suspended | 401 | Same | Common checks |
| GET and PUT /me/call-settings | Pass | 403 suspended | 401 | Same | Common checks |
| GET and PUT /v1 and /v2 /friendships/:id/call-consent | Pass | 403 suspended | 401 | Same | Consent deadline on sign-in, era fence on writes |
| POST /v2/friendships/:id/call-consent/confirm | Pass | 403 suspended | 401 | Same | Era fence. Redis 503 translated to 500 here |
| GET and PUT /v3/friendships/:id/call-consent, POST its /confirm | Pass | 403 suspended | 401 | Same | When enabled, held release and deadline. Era and rate where applicable |
| GET /me/practice, /talk-requests, /talk-requests/:id | Pass | 403 suspended | 401 | Same | Common checks |
| PUT /me/practice, POST /talk-requests/:id/actions | Pass | 403 suspended | 401 | Same | Rate service and write budgets where used |
| POST /talk-requests | Pass | 403 suspended | 401 | Old refusal | Rate service, admission, transaction |
| POST /calls | Pass | 403 suspended | 401 | Old refusal | Rate service, occupancy or cleanup |
| GET /calls/:callId | Pass | 403 suspended | 401 | Same | Common checks |
| POST /calls/:callId/actions | Pass | 403 suspended | 401 | Same | Provisioning and cleanup |
| POST /calls/:callId/token | Pass or 403 not_accepted or ring_expired | 403 suspended | 401 | Same | Rate service and media |
| POST /blocks, /reports | Pass | 403 suspended | 401 | Same | Reports rate service |
| GET /events upgrade | 101 | 403 suspended | 401 | Same | Subprotocol, rate and admission. Existing sockets close |
| POST /internal/livekit on separate listener | Independent | Independent | Independent | Same | 401 invalid signature, 503 inbox or check failure |

All account routes can encounter 503 internal on bounded sign-in work or admission. A 401 raised later in a marked request gets a second look with its own second. A gone sign-in stays 401, a bar becomes 403 suspended, active again or uncertain becomes 503. Other errors such as a database exception can still be 500. This is a state table, not a claim that every infrastructure failure maps to 503. No incorrect steady-state account disposition found. The old-client wording is too broad.

## Evidence

394 shared tests and 195 selected backend tests passed. Server files covered suspended, barred-routes, account-status, delete-account, session-routes, staff/decide and client-version. The matrix combines enumeration tests, spot checks and reading. No exhaustive outage injection. Scripts run from services/backend with NODE_ENV=test YAARIAN_TEST_DATABASE=yaarian_astra_a2_test timeout 45s ../../node_modules/.bin/tsx ../../../../data/astra-a2/NAME.mts. upgrade.mts intentionally demonstrates the stale constraint in a fresh review database and ends red. joined.mts, order.mts and end.mts ran successfully under the clarified behavior. finish.mts dropped only the named test database and verified absence. No full server suite, real LiveKit, provider, phone, crash or restore test. No tracked changes.
