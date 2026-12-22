# Yaarian mobile consent-sync rework (T-028 design, draft)

Status: design only (`docs/T-028-client-rework-design`, from `main` at `7c7caef`). PRs `#94` and `#95` stay paused and nothing is implemented
without human approval (`D-143`). No `@yaarian/shared` contract change is needed unless the human chooses an option noted in §9.

## 1. Question and constraints

**Question.** Now that the backend owns consent write order on `/v3/friendships/:id/call-consent` (T-030) and T-029 is removing cross-account
lock coupling, what is the smallest correct mobile client design for call-consent sync, and what happens to each module in `#94` and `#95`?

| Constraint | Source |
|---|---|
| Call consent is per-friend, private, warmed-up only, and mutual; viewer never sees friend's toggle unless both are on; revoking is silent. | `PROJECT.md` ("yaarian" product rules); `docs/threat-model.md` TB2 |
| Two-step served-watermark privacy: server sends unnumbered offers with opaque expiring receipts; only `POST .../confirm` assigns a revision. | `D-093`, `D-104`, `D-106`; `projects/yaarian/docs/revision-design-addendum-watermark.md` |
| Dispatch mints a fresh receipt when a mutual rise is still current after the recipient's base moved. | `D-116` (`F-T-028-1501`) |
| M1 WebSocket events are best-effort hints on one backend instance; clients resync over REST on `(re)connect` and foreground. | `PROJECT.md` ("Accepted limitation: M1 delivery model") |
| Session token stays in `Authorization` or `Sec-WebSocket-Protocol`, never URLs/logs; receipts stay in RAM only (never URLs, logs, analytics or disk); no personal/device data on wire; strict schemas. | `PROJECT.md` ("yaarian" rules, "Privacy"); `docs/threat-model.md` TB1, TB5; `packages/shared/src/consent.ts:62-67` |
| Only the `D-111` mobile test list may change without a new human decision; mounting `ConsentToggle` or enabling `Call` waits on T-029 and human approval. | `D-111`, `D-126`, `D-136`, `D-143`; `tasks/T-029.md:5-6` |
| `@yaarian/shared` is orchestrator-locked; no new npm packages without supply-chain review; PRs target <= ~400 changed lines (with tests) and <= 1 critical area. | `PROJECT.md` ("Reviews", "Dependencies", "Interface lock"); `docs/review-protocol.md` §1; `docs/lessons.md` Part C |

## 2. The real starting point on `main` (`7c7caef`)

**What the server guarantees today:**
- **Shared contracts (`packages/shared/src/`):** `consent-ordered.ts:24-99` already exports `CONSENT_WRITER_HEADER` (`"consent-writer"`),
  `OrderedConsentUpdate` (`{ friendshipId, enabled, writer, op, writeSeq, base, era }`), `OrderedConsentOffer` (`CallConsentOffer` + `{ era,
  ownVersion }`), `OrderedConsentReply` (`{ offer, high }`), `OrderedConsentConflict` (`{ error: "conflict" | "not_warmed_up", reason: "duplicate"
  | "sequence" | "unseen" | "era" | "warmup", high, ownVersion, era }`), and `orderedConsentFixtures` (`105-135`). `signaling.ts:103-116` exports
  `SIGNALING_PROTOCOL_VERSION_V3 = 3` and `ServerEventV3` (`yaarian.v3`).
- **Activation (`services/backend/src/`):** `config.ts:67,97` defaults `CONSENT_V3_ENABLED` to `false` and rejects `"true"` outside
  `development`/`test` (`D-182`). When enabled, `app.ts:151,157` mounts `/v3/friendships/:id/call-consent` and `yaarian.v3` subprotocol
  negotiation (`delivery.ts:63-67,380-385`, requiring `[protocol, sessionToken]`).
- **Constant-time 2 s budget (`auth/deadline.ts`, `consent/v3.ts`, `delivery.ts`):** `markIngress` stamps `REQUEST_BUDGET_MS = 2_000` before body
  read (`deadline.ts:6,25-28`). `v3.ts:35,44-56,188-232` caps transactions at `statementCapMs: 1_500` and `lockCapMs: 1_000` (`503 internal`
  rollback on expiry) and holds every `GET`, `PUT`, `POST /confirm`, and pre-handler error until `t + 2,000 ms` after releasing DB locks.
  `changeWithin` (`delivery.ts:356-363`, `v3.ts:218`) queues the writer's v3-only `consent.updated` echo after `COMMIT` and after `t + 2 s`.
- **Write ordering (`consent/ordering.ts:42-129`, `v3.ts:76-103,140-154`, `off.ts:32-34`):** Every v3 route fences `consent_era` `FOR SHARE`
  (`era.ts:131-136`), takes shared `A`/`P` keys (plus shared `C` and live calls `FOR KEY SHARE` on `OFF`), and locks only the viewer's
  `consent_owners` and `consent_writers` rows `FOR UPDATE`—never the friend's rows. `decideOrderedConsent` rejects mismatched `era`, seen `op`
  (`duplicate`), and `writeSeq <= high` (`sequence`) with `409` without mutating rows; then commits `high = writeSeq` and `op`; for `ON` rejects
  `base > ownVersion` or another writer's `last_off > base` (`409 unseen`) and `!warmedUp` (`409 warmup`, read after the owner lock); never
  checks `base` or `warmedUp` on `OFF`; increments `own_version` even on no-op, bumps `write_stamp` on real change, and stamps `last_off =
  ownVersion + 1` on `OFF`.
- **Receipts, watermark, rises, restore (`receipts.ts`, `v3.ts`, `notice.ts`, `era.ts`, `limits.ts`):** `receipts.ts:6-43` seals 256-byte padded
  records under an HKDF per-era volatile key (`60 s` TTL from ingress `arrivedAt` on REST/echo, or from dispatch in `orderedDelivery.mint`,
  `v3.ts:109,129-137`). `POST /v3/.../confirm` rate-limits at 60/min per account (`limits.ts:6`, `v3.ts:228`), rejects invalid/wrong-era/superseded
  receipts with `409 conflict` and `expiresAt <= arrivedAt + 2,000` with `410 receipt_expired` (`v3.ts:161-166`), advances `confirmed_revision`
  only when the 3-bit projection changed, and rotates `generation + 1` (`v3.ts:167-172`). `NoticeQueue` (`notice.ts:185-205`) emits mutual rises
  after `COMMIT` and is silent on `OFF`. `enforceEraBarrier` (`era.ts:69-90,113-123`; `D-180`) wipes `consents`, `consent_ops`, and
  `consent_writers`, zeroes `consent_owners` counters, and bumps `generation`.
- **Remaining T-029 gap:** `activeFriendship` still calls `lockAccounts` (`FOR UPDATE` on both accounts) at `friends.ts:70` and
  `consent/routes.ts:77,103,147` (legacy v1/v2 `GET`, v2 `confirm`, `warmEligibleFriendships`) until T-029 S5b and the v3 cutover land.

**What the mobile client on `main` does today:**
- `ConsentToggle` and `ConsentSync` are parked (`apps/mobile/__tests__/parkedModules.test.ts:7`), and `SignedInApp.tsx:130` passes `null` consent
  into `startCallHandler` (`calls/callScope.ts:60-69`).
- `api/client.ts:253-294` has v1 and v2 consent calls only, with no request timeout; `api/errors.ts:17,53-55` parses error bodies with strict
  `{ error }`, collapsing v3's 5-field `409 OrderedConsentConflict` into `ApiError("internal", 409)`.
- `SignedInApp.tsx:82-98` connects only `yaarian.v1` (`events/eventSocket.ts:28-47`), refreshes live calls on socket `open`, and does not wire
  `watchForeground` (`calls/refreshTriggers.ts:15-19`).
- `sync/resource.ts:62-378` (v1 sequence/hint machine) has one caller: `viewmodel/consentSync.ts:6`. `session/sessionStore.ts:20,113-389` owns
  device-only SecureStore (`yaarian.cleanup`), with no consent journal.

## 3. Client state and the ONE display and write rule

**Durable journal per `(accountId, friendshipId)`:** Written lazily on first `PUT` (pure reads write nothing) through `SessionStore`'s
`SerialQueue` with its `live.sessionToken` guard (`sessionStore.ts:226,371`) in device-only `expo-secure-store`
(`WHEN_UNLOCKED_THIS_DEVICE_ONLY`). Writes index `yaarian.consentIndex.<accountId>` (capped at 50 IDs, <= 1.6 KB, evicting oldest settled entry)
before `yaarian.consent.<accountId>.<friendshipId>` (~170 B: `{ installId, era, writer, nextSeq, knownVersion, pending }`, where `pending` is
`{ op, writeSeq, base, era, enabled } | null`). Receipts never touch disk.

**In-memory state per `(SessionScope, friendshipId)`:** `C` (`{ friendshipId, mine, mutual, warmedUp, revision } | null`), `confirmedOwnVersion`
(`number`), `era` (`number | null`), `writer` (`UUIDv4`), `nextSeq` (`>= 1`), `knownVersion` (`>= 0`), `readSeq` (`>= 0`), `flyingReads`
(`Set<number>`), `queuedRefresh` (`boolean`), `doubtAt` (`number | null`), `supersededRun` (`0..3`), `confirmQueue` (1 active `POST /confirm` +
`62 s` monotonic receipt memory; exposes `unresolved` and `foreign`), `activePut` (`{ tuple, attemptId, inFlight, retrying } | null`),
`queuedTap` (`{ enabled, base } | null`), `replyRecord` (`{ mine, receipt, at } | null`), `seenSincePut` (`Set<string>`), `views` (`>= 0`;
detached when `0`), `retired`, `finishing`, `closed`, `notice`, `loadError`.

**THE ONE RULE:**
- **Shown:** `C` updates only when a same-era `POST /confirm` returns `revision > C.revision` (or any revision when `C === null`). Let
  `ownPending` hold when `queuedTap`, `activePut`, or `replyRecord` is non-null; `checked` is `queuedTap.enabled ?? activePut.tuple.enabled ??
  replyRecord.mine ?? C?.mine ?? false`. Let `checking = !retired && (doubtAt !== null || confirmQueue.unresolved > 0 || activePut?.retrying ===
  true)`. The switch is enabled iff `!retired && C?.warmedUp === true`; `"you can both call"` and `canCall` hold **iff** `!retired && C !== null
  && C.warmedUp && C.mine && C.mutual && !checking && !ownPending`.
- **Sent:** At most one `PUT` is in flight. `flip(enabled)` (accepted when open, attached, not retired, and `C?.warmedUp === true || (!enabled &&
  ownPending)`) sets `queuedTap = { enabled, base: knownVersion }`, superseding any retrying `activePut`. When no `PUT` is in flight: `OFF` never
  collapses and never waits—persist `nextSeq` + `pending` and send at once (if SecureStore write fails on `OFF`, rotate in-memory `writer` to a
  fresh unpersisted UUID at `writeSeq = 1` and send anyway; if it fails on `ON`, fail closed with `notice`); `ON` waits only while
  `confirmQueue.foreign > 0`, collapses iff `replyRecord?.mine === true && doubtAt === null && !activePut && seenSincePut` holds only
  `replyRecord.receipt`, and otherwise persists and sends with its frozen `base`. Re-check `closed`, `retired`, and `era` after `await` before `fetch`.

**Edge cases covered by this rule:**
- **Lost reply:** Every `GET`, `PUT`, and `POST /confirm` aborts at `10 s` (headers + body). A lost `GET` with no offer sets no `doubtAt`, sets
  `loadError` only if `C === null`, and backs off `1..30 s` when `seq > doubtAt`. A lost `POST /confirm` marks `doubtAt` at the offer's arrival
  and backs off `1..30 s`. A lost/5xx/429/malformed `PUT` (including any `409` failing strict `OrderedConsentConflict` parse) marks `doubtAt =
  readSeq` and retries the **identical** tuple (`1..30 s` backoff + reconnect/foreground); reads never retire a pending `PUT`.
- **Late reply:** Attempts carry `attemptId` and `era`; completions after `10 s` abort, `close()`, `retire()`, or era reset are dropped.
  Confirmations with `revision <= C.revision` leave `C` unchanged (an equal revision on a `GET` with `seq > doubtAt` clears `doubtAt`). A late
  `PUT` `200` whose receipt already settled in the `62 s` memory sets no `replyRecord` (`F-T-028-1803`).
- **Duplicate / out-of-order event:** `ConfirmQueue` deduplicates receipts while pending and for `62 s` after settlement (`F-T-028-1802`). If a
  `PUT` WS echo arrives before its HTTP `200`, `promote(receipt)` retags the pending `"event"` job to `"reply"` keeping its initial arrival mark
  `at` (`F-T-028-1806`). `replyRecord` clears only on its own receipt's confirmation, a confirmed `GET` with `seq > replyRecord.at`, or the next
  `PUT` dispatch (`F-T-028-1821`). Recovery `GET`s never discard queued `"reply"` jobs. Idle state with `confirmedOwnVersion < knownVersion`
  marks `doubtAt` and verifies.
- **Reconnect & background/foreground:** Every socket transition to `open` (including the first, `F-T-028-1810`) and `AppState` `"active"` calls
  `scope.resync()`: rechecks monotonic deadlines, wakes `PUT` retries, marks `doubtAt = max(doubtAt, readSeq)`, and runs at most 1 active + 1
  coalesced `GET` if attached (or keeps `doubtAt` owed while detached).
- **Process restart:** Zero receipts on disk. On open, if stored `installId` matches `yaarian.installId`, restore `{ era, writer, nextSeq,
  knownVersion }` and replay persisted `pending` per §9 Q3; if missing, corrupt, or mismatched, mint a fresh `writer` (`nextSeq = 1`) and drop
  stale `pending`.
- **Logout or account switch:** Token-pinned `ApiClient` (`api/client.ts:115`). `signOut()` drains for `<= 5 s`: stops `ConfirmQueue`/reads/journal
  writes, awaits in-flight `PUT` without retry, sends `queuedTap` once (`2 s + 2 s = 4 s < 5 s`), then `close()`. In parallel, `SessionStore.clear`
  (`yaarian.cleanup`) deletes `yaarian.consent.<accountId>.*` before `yaarian.consentIndex.<accountId>`. A `401` calls `scope.close()`
  synchronously with no drain (`F-T-028-1804`).
- **Block or unfriend mid-write:** Any `404` on `GET`/`PUT`/`POST /confirm`, or `block.applied` matching optional `friendAccountId`
  (`signaling.ts:61`), sets `retired = true`, stops queues and timers, aborts requests, deletes the journal entry, and publishes `canCall: false`
  (`F-T-028-1805`).
- **Two devices of one account:** Distinct random `writer`s share the server watermark. Overtaken confirmations get `409 conflict` and coalesce
  into one `GET` + `confirm`. Cross-device `OFF` stamps `last_off`, rejecting unseen `ON` with `409 unseen` (retires `activePut`, sets `doubtAt`,
  no auto-rebase). `409 warmup` retires with notice; `400` retires with notice while keeping prior `doubtAt`. `409 sequence` on the latest intact
  tap rotates `writer` + `op` once at `writeSeq = 1` preserving frozen `base` and retries at once.
- **Era change (W4):** Any authenticated v3 `200` or `409` with `era > currentEra` clears `C`, `confirmedOwnVersion`, `knownVersion`,
  `replyRecord`, `seenSincePut`, `flyingReads`, `confirmQueue` and timers, sets `currentEra = era`, rotates `writer` (`nextSeq = 1`), drops
  pending/queued `ON`, carries only pending/queued `OFF` at `{ writer, op, writeSeq: 1, base: 0, era }`, marks `doubtAt`, and reads fresh.
  Messages with `era < currentEra` are ignored.
- **Receipt expiry & clock differences:** Expiry is server-decided (`410 receipt_expired` at `expiresAt <= arrivedAt + 2,000`, `v3.ts:165`);
  client never compares `Date.now()` to server time and uses an injected monotonic clock (`performance.now()`) for all timers and `62 s` receipt memory.
- **Synchronous callback re-entrancy (`docs/lessons.md` Part D #5):** Transitions update state and `this.snapshot` before entering one `flush()`
  loop. Re-entrant `flip`, `dispose`, `retire`, `finish`, or `close` inside a listener only updates `this.snapshot` and marks `dirty = true`; the
  listener loop breaks when `this.snapshot !== published || this.closed`, republishes if `dirty`, and calls `dispatch()` **once** on the settled
  state. `GET` replies enqueue `ConfirmQueue` jobs synchronously, closing `F-T-028-1822` with no async gap or `applying` set.

## 4. Options and recommendation

| Option | Summary | Failure modes and costs |
|---|---|---|
| **A. Patch `#95` + `#94` stack to v3** (`Resource` -> `RevisionResource` -> `ConsentSyncV2` + `ConfirmQueue`) | Follow `#106` §11.5 items 2–3: keep `RevisionResource` subclassing `Resource` (15 `protected` fields) and add v3 nonces, retries, era resets and journal. | **High review-loop risk (`docs/lessons.md` Part C #1).** Four stateful classes split ownership across `await`s (`1821`, `1822`, `1901`–`1908` all occurred at their seams). Nothing else uses `RevisionResource` (`CallSettings` uses `CallSettingsWriter` without receipts or eras). `#94` conflicts with `main`'s `calls/` wiring in `SignedInApp.tsx`. |
| **B. Flat v3 `OrderedConsentSync` + `ConfirmQueue` + `ConsentJournal` (RECOMMENDED)** | Leave `sync/resource.ts` and v1 `ConsentSync` untouched. Build one single-owner v3 state machine per friendship, keep adapted `ConfirmQueue`, and persist lazy SecureStore journal entries. | **Smallest correct v3 design (~580 non-test lines across slices).** Zero inheritance seams, zero async gap between `GET` and `ConfirmQueue`, zero `@yaarian/shared` edits, zero new packages, and existing v1 tests stay untouched. Costs ~170 B in SecureStore per toggled friendship. |
| **C. Drop paused code and poll over REST** (`GET /v3` + `POST /v3/confirm` on attach, reconnect, foreground and timer; ignore WS `consent.updated`) | Drop live consent event confirmation and `promote`; discover friend mutual rises only via REST `GET` + `POST /confirm`. *(Unconfirmed polling is rejected: violates `D-093`/`D-106`.)* | **4 s minimum read latency** (`2 s` `GET` + `2 s` `confirm`, `v3.ts:52`); mutual `Call` lags by `poll_period + 4 s`. Every poll rotates `consent_owners.generation` (`v3.ts:169`), causing self-inflicted `409`s against `PUT`s or a second device, holds 1 of 2 `DB_VIEWER_SLOTS` (`config.ts:41`), and burns the 60/min `consentConfirm` limit (`limits.ts:6`). **Violates `D-111`** ("uncontested event waits for one POST and no GET") without a new human decision. |

## 5. Phases, timers and late-result rules

| Phase / timer | Clock start (monotonic) | Total bound | What a late result or expiry does |
|---|---|---|---|
| HTTP request (`GET`, `PUT`, `POST /confirm`) | `fetch` dispatch (`api/client.ts:131`) | `10_000 ms` (headers + body; server releases at `2_000 ms`, `v3.ts:52`) | `AbortController.abort()` settles attempt once as `ApiError("network", 0)`; late completion with old `attemptId` is dropped. Server may still commit (`PUT` retries same `op`; `confirm` marks `doubtAt`). |
| Confirm queue (`ConfirmQueue`) | Job becomes `active` | `10_000 ms` via `POST /confirm` `AbortSignal` (1 active per friendship) | Fails active job once, marks `doubtAt = job.arrivedAt`, remembers receipt for `62_000 ms`, pumps next job. Late callback fails `active === job` check. |
| Receipt dedup memory | Receipt leaves queue | `62_000 ms` (`60 s` server TTL + `2 s` release margin; never count-evicted) | Duplicate offer within `62 s` is dropped (or promoted if `PUT` reply matches pending echo); after `62 s` server rejects any replay with `410`. |
| Superseded read repeat + read backoff | Covering `GET` (`seq > doubtAt`) fails | `3` immediate repeats (`0 ms`) on `confirm` `409`/`410` (`<= 16 s`), then `1_000..30_000 ms` doubling; other failures back off at `1_000 ms` at once | Cleared **only** when a same-era `GET` (`seq > doubtAt`) succeeds `POST /confirm`. Late `GET` (`seq <= doubtAt`) may advance `C` if higher, never clears `doubtAt`/backoff. Paused while detached. |
| Ambiguous `PUT` retry backoff | `PUT` fails with `network`, abort, `invalid_response`, `429`, `5xx` | `1_000..30_000 ms` doubling (separate timer; woken on reconnect/foreground; runs detached) | Re-sends identical `{ writer, op, writeSeq, base, era, enabled }` until `200`, valid `409`, `400`, `404`, `401`, era reset, or newer user tap. Late reply to older attempt dropped by `attemptId`. |
| Sign-out drain (`SessionScope.drain`) | `AuthController.signOut()` (`sessionScope.ts:84`) | `5_000 ms` (`SIGN_OUT_DRAIN_MS`; healthy in-flight + queued `PUT` = `2 s + 2 s = 4 s`) | Stops confirms/reads/journal writes; awaits in-flight `PUT` without retry, sends `queuedTap` once; at `5_000 ms` (or `0 ms` on `401`) `close()` aborts requests and ignores callbacks. |

## 6. Two-run privacy argument

Fix viewer V's taps, monotonic clock, and transport schedule. Compare two runs differing only in friend F's private toggle when V is not entitled
to see mutual consent: **(I)** `V.mine = false` while F stays `false` vs toggles `false -> true -> false`; **(II)** `V.mine = true` while F stays
`false` vs silently revokes `true -> false` before or during V's request.
1. **Wire inputs:** When `V.mine = false`, `v3.ts:119` projects `mutual: false`, `NoticeQueue` emits nothing (`notice.ts:164,191`), `ownVersion`
   and `high` count only V's writes (`ordering.ts:47-52,114`), `revision` moves only when V's 3-bit projection changes (`v3.ts:167`), and receipts
   are fixed 256-byte random-nonce AES-GCM ciphertexts (`receipts.ts:27-41`). On F's `OFF`, V gets no frame or push; if an unconfirmed mutual
   offer was lost before F revoked, V never confirmed `mutual: true`, so V's next confirmed `mutual: false` moves `revision` by `+0` (`D-106`);
   still-current delayed rises mint fresh receipts at dispatch (`v3.ts:129-137`, `D-116`, closing `F-T-028-1501`).
2. **Timing:** `v3.ts:49-55,165,188-192` releases every `GET`, `PUT`, `POST /confirm`, and error at `t + 2,000 ms`, seals REST receipts at
   `arrivedAt + 60 s`, checks expiry at `arrivedAt + 2 s`, locks zero friend consent rows, and—once T-029 S5b closes `F-T-028-2044`/`2081`—shares
   no account-lock wait with F. Client timers depend only on V's own transport outcomes.
3. **Requests, UI, logs, disk:** Write dispatch never reads unconfirmed `mutual`. UI shows `"you can both call"` and `canCall` only when confirmed
   `mine && mutual && warmedUp && !checking && !ownPending`, and `null` when `mine && !mutual` (`viewmodel/consent.ts:23-32`). Client modules emit
   zero logs; receipts stay in RAM; SecureStore stores only V's `{ installId, era, writer, nextSeq, knownVersion, pending }`; `writer`/`op` are
   per-friendship random UUIDv4s (`consent-ordered.ts:17-19`).

## 7. Per-module disposition of `#94` and `#95`

(`api/{client,endpoints,errors}.ts`, `events/{bus,eventSocket,serverEvents}.ts`, `viewmodel/errorText.ts`, `consentContract.test.ts` and
`s3-astra-89.test.ts` from `#89` are on `main`; extend additively for v3.)

| Module / tests in `#95` and `#94` | Disposition | Reason |
|---|---|---|
| `src/sync/confirmQueue.ts` (`#95` + `#94` `promote`) | **KEEP (adapt)** | Sound single-purpose FIFO confirm queue with `60 s+` receipt memory (`1802`), `promote` (`1806`), `releaseQueued` (`1701`). Add `AbortSignal`, `at` mark, `hasSettled`, `resetForEra`; drop `readSettled` and keep `"reply"` out of recovery discard. |
| `src/sync/resource.ts` diff (`#95`) | **DROP** | Keep `main`'s `resource.ts` untouched (`private` fields intact) for legacy v1 `ConsentSync`. |
| `src/sync/revisionResource.ts` (`#95`, `#94`) | **DROP** | Unused elsewhere; splitting state across `Resource`/`RevisionResource`/adapter caused `1821`, `1822`, `1901`–`1908`. |
| `src/viewmodel/consentSyncV2.ts` (`#94`) | **REWRITE** | v2-only. Replace with flat v3 `src/viewmodel/orderedConsentSync.ts` + `src/sync/consentJournal.ts`. |
| `src/viewmodel/consentSync.ts` (`#94`) | **KEEP (adapt)** | Keep `ConsentView` and `consentSyncFor(scope, friendshipId, friendAccountId?)` routing protocol `3` -> `OrderedConsentSync`, `1` -> `ConsentSync`. |
| `src/sync/sessionScope.ts` (`#94`) | **KEEP (adapt)** | Keep `resync()` and `consentProtocol` (`1 | 3`, default `1`); pass `accountId` + journal hooks. |
| `src/SignedInApp.tsx`, `App.tsx` (`#94`) | **REWRITE** | `#94` predates `main`'s `calls/` runtime (`SignedInApp.tsx:73-98,130`). Re-wire on `main` in slice M5. |
| `confirmQueue.test.ts`, `s3-astra-95.test.ts` (`#95`) | **KEEP (adapt)** | Direct unit tests for `ConfirmQueue` (`1801`, `1802`). |
| `readSettlement.test.ts`, `s3-r2-astra-{95,ui}.test.ts`, `consentReceipts.test.ts`, `consentFixPass.test.ts`, `s3-astra-{94,open}.test.ts`, `s3-r2-astra-94.test.ts`, `consentV2Wiring.test.ts`, `delta.test.ts`, `receiptHarness.ts` | **PORT to v3** | Reviewer schedules (`1701`, `1801`–`1812`, `1821`, `1822`, `D-111` cases) ported to v3 `OrderedConsentReply`/`OrderedConsentConflict` on `OrderedConsentSync`. |
| `#94` edits to existing v1 tests (`consentSync*.test.ts`, `clientSync.acceptance.test.ts`, `resource.test.ts`, `sessionScope.test.ts`, `s2AstraGuards.test.ts`) | **DROP edits** | Keep existing v1 tests untouched on `main` (§9 Q2); put v3 suites in `orderedConsent*.test.ts`. |

## 8. Slice plan (<= ~400 changed lines with tests per PR, 0–1 critical area)

Mobile slices touch `apps/mobile/**` (`0` globs in `ship/critical_paths.txt`; reviewed per `D-126`). Slices M1–M4 leave `ConsentToggle` parked
(`parkedModules.test.ts:7`) and can land once `D-143` is lifted.
1. **Slice M1 (~320 lines): v3 REST & WS transport.** Add `/v3/...` paths, `Consent-Writer` header, typed `200 OrderedConsentReply` / `409
   OrderedConsentConflict` (`errors.ts:17` unchanged for other routes), `AbortSignal`, `parseServerFrameV3`, `connectEventsV3` (`yaarian.v3`),
   `BusEvent` v3 member. *Depends on:* T-030 S1 & S6 (on `main`), `D-143` go. *Acceptance tests (`orderedConsentContract.test.ts`):* round-trip
   `orderedConsentFixtures` (`consent-ordered.ts:116-135`); reject wrong `friendshipId`, `v: 1|2` frames (`update_required`), unpicked
   `yaarian.v3`, and malformed `409` (`invalid_response`); parse all five `409` reasons; `10 s` body-read abort throws `ApiError("network", 0)`;
   `misc.test.ts` v1 checks stay green.
2. **Slice M2 (~360 lines): `ConfirmQueue` + `ConsentJournal` + logout erasure.** Add adapted `sync/confirmQueue.ts`, `sync/consentJournal.ts`,
   and `SessionStore.deleteKeys` cleanup of `yaarian.consent.<accountId>.*` + `yaarian.consentIndex.<accountId>` under `yaarian.cleanup`
   (`sessionStore.ts:241,356`). *Depends on:* M1. *Acceptance tests:* `1801`, `1802` (64-offer burst within `62 s`), `1806` (`promote` survives
   detach), `10 s` confirm abort, crash-safe logout/401 erasure preserving a new session (`A5e`), `installId` mismatch rotates `writer`, 50-ID cap
   evicts only settled entries, post-sign-out journal save writes nothing.
3. **Slice M3a (~390 lines): `OrderedConsentSync` reads, confirms, display & re-entrancy.** Add `viewmodel/orderedConsentSync.ts`
   read/confirm/event/detach/retire/close paths and synchronous `flush()` loop (parked). *Depends on:* M2. *Acceptance tests:* `1801`, `1804`,
   `1805`, `1807`, `1808`, `1811`, `1822` (success & loss), `1901`, `1909`, and synchronous re-entrancy (`retire()`, `close()` and `flip(false)`
   inside a listener stop stale notifications and send zero stale calls).
4. **Slice M3b (~380 lines): `OrderedConsentSync` v3 writes, retries, conflicts & eras.** Complete `PUT` dispatch, `1..30 s` exact-tuple retry,
   `409` reasons, Keychain-failure `OFF` fallback vs `ON` fail-closed, W4 era reset, and `consentSyncFor` protocol `3`. *Depends on:* M3a.
   *Acceptance tests:* `1803`, `1821`, `1902`/`1921`, `1903`, `1904`, `1905`, `1908`, `1941`, `1942`/`1961`, `1943`, `2041`/`2042`, `2043`, plus
   `D-111` receipt and `delta.test.ts` suites on v3.
5. **Slice M4 (~370 lines): v3 model server & finite schedule explorer.** Add `orderedReceiptServer.ts` (W1–W5) and `orderedConsentExplorer.test.ts`
   running `S1`, `#106` seeds `a`–`k` with serial phase-B drain (50 rounds / 1,000-step guard, `1944`/`1945`/`1962`), and paired silent-revoke
   equivalence (`R12`, `R13`). *Depends on:* M3b.
6. **Slice M5 (~320 lines): Production `yaarian.v3` wiring & unparking.** Wire `SessionScope` (`consentProtocol: 3`, `resync()`), `App.tsx`,
   `SignedInApp.tsx` (`connectEventsV3` + `refreshOnSocketStatus`, `watchForeground`, `block.applied` retirement, `ConsentToggle` in `ChatScreen`,
   verified `!checking && !ownPending` consent into `startCallHandler` at `SignedInApp.tsx:130`), and unpark `viewmodel/consentSync` +
   `screens/ConsentToggle` (`parkedModules.test.ts:7`). *Hard gates before M5:* **(a)** T-029 complete on `main` (S5b removing `lockAccounts` in
   `friends.ts:70`/`routes.ts:77,103,147` + real-Postgres `2044`/`2081` paired tests green), **(b)** separate backend CRITICAL PR
   (`services/backend/src/consent/**`, `config.ts:67,97`) disabling legacy v1/v2 consent routes and enabling `CONSENT_V3_ENABLED` outside dev/test
   (`#106` §11.5 item 4), and **(c)** human unpark go (`D-143`, `D-053`, `D-117`). *Acceptance tests:* `1810` (first and reconnect `open` resyncs
   consent and live calls), foreground resync, `block.applied` clears `canCall`, `startCallHandler` gated while `checking || ownPending`.

## 9. Decisions the human must make

1. **Client architecture and paused PRs `#94`/`#95` (`D-143` gate).** Once you lift the `D-143` pause on mobile consent work, which design should
   be implemented?
   - **(a) RECOMMENDED:** Close paused v2 PRs `#94` and `#95` (keeping their branches for reference) and build Option B (`OrderedConsentSync` +
     adapted `ConfirmQueue` + SecureStore `ConsentJournal`) in parked slices M1–M4, holding M5 behind T-029 completion and the backend v3 cutover.
   - **(b):** Resume `#95` and `#94` and layer v3 write nonces, retries, era resets, journal, and `main`'s `calls/` rebase onto `RevisionResource`
     + `ConsentSyncV2` (Option A).
   - **(c):** Drop live `yaarian.v3` consent event confirmation and use confirmed REST-only v3 sync on attach/reconnect/foreground/timer (Option C;
     requires superseding `D-111`'s live-event rules).
2. **Existing v1 mobile consent test files vs `D-111`.** `D-111` locked a v2 test-edit list where ambiguous `PUT`s did not retry; under v3
   (`D-136`/`#106` R6, R10), ambiguous `PUT`s keep `checking: true` and retry `1..30 s` until settled. How should test files be organized?
   - **(a) RECOMMENDED:** Keep legacy v1 `ConsentSync`, `sync/resource.ts`, and every existing v1 test file on `main` untouched as regression
     guards until legacy v1/v2 backend routes are removed, and place all `D-111` and `#106` v3 acceptance suites in new `orderedConsent*.test.ts` files.
   - **(b):** Approve a v3 addendum to `D-111` re-pointing the `D-111`-listed consent test files directly to `OrderedConsentSync` (updating mocks
     to `OrderedConsentReply` and settling ambiguous-`PUT` retries before `checking: false` assertions).
3. **Unresolved writes across cold process restart and long offline gaps (`#106` item `1982 / D-137`).** On `main` (`ordering.ts:94,103`), v3 `OFF`
   never checks `base`, so an offline device's persisted `OFF` replayed days later overrides another device's newer `ON`. Across a cold app restart
   (with an intact device-only journal), what should be replayed?
   - **(a) RECOMMENDED:** Persist and replay unresolved `OFF` writes across reconnect and cold restart until settled (so an app kill or offline
     drop never loses a revoke), while dropping unconfirmed `ON` writes on cold restart (keeping `nextSeq` reserved so launching the app never
     auto-enables calls).
   - **(b):** Persist and replay both unresolved `OFF` and `ON` writes across cold restart (`#106` R14 literal rule; `ON` still fails closed on
     `409 unseen` after another device's `OFF`, or `409 duplicate` if already applied).
   - **(c):** Persist `{ installId, era, writer, nextSeq, knownVersion }` only, and never replay an unfinished `PUT` after cold process restart
     (live-session reconnect/background retries still run).

## 10. What could not be verified

- **Not run (design-only, no installs or code edits):** `npm ci`, Jest/Vitest suites, `npm run typecheck`, `npm run lint`, `bash scripts/check.sh`
  (invokes `uv sync`), Docker/Postgres W5 `t + 2 s` wall-clock latency, and physical-device Keychain/Keystore per-item size behavior.
- **Not read (outside prompt's read list):** `ship/decisions.md` entries outside the 10 named IDs (`D-053`, `D-117`, `D-130`, `D-137`, `D-200`,
  `D-209`), raw `ship/reviews/T-028.*.json` artifacts for `F-T-028-2044` (read via `D-143`, `tasks/T-029.md:14-18` and
  `1f06999:apps/mobile/docs/client-sync.md:334,436-437`), and any unmerged T-029 S5b branch or `lock-coupling-design.md` (not on `main` at `7c7caef`).
