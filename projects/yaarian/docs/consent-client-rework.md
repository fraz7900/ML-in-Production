# Yaarian mobile consent-sync rework (T-028 design, draft, fix pass 1)

Status: design only (`docs/T-028-client-rework-design`, merged with `main` at `b37e3d0`). **Written for recommended option (a), subject to
`D-239` (PENDING):** the human has not yet chosen the design direction or lifted the `D-143` pause on mobile consent work. No code or
`@yaarian/shared` contract is changed by this document.

## 1. Question and constraints

**Question.** With `/v3/friendships/:id/call-consent` (T-030) on `main` and T-029 S5b/S5c merged, what is the smallest safe mobile design for
call-consent sync, and what happens to `#94` and `#95`?

| Constraint | Source |
|---|---|
| Call consent is per-friend, private, warmed-up only, and mutual; viewer never sees friend's toggle unless both are on; revoking is silent. | `PROJECT.md` ("yaarian" product rules); `docs/threat-model.md` TB2 |
| **Core OFF invariant:** a tapped `OFF` is stored on the device before anything else happens, stays stored until the server's reply settles it, and is resent by the app itself. The app never shows a settled `OFF` while the server may still be `ON`. | Fix pass 1 brief (closes `F-T-028-2101`–`2105`) |
| Two-step served-watermark privacy: server sends unnumbered offers with opaque expiring receipts; only `POST .../confirm` assigns a revision. | `D-093`, `D-104`, `D-106`; `projects/yaarian/docs/revision-design-addendum-watermark.md` |
| Dispatch mints a fresh receipt when a mutual rise is still current after the recipient's base moved. | `D-116` (`F-T-028-1501`) |
| M1 WebSocket events are best-effort hints on one backend instance; clients resync over REST on `(re)connect` and foreground. | `PROJECT.md` ("Accepted limitation: M1 delivery model") |
| Session token stays in `Authorization` or `Sec-WebSocket-Protocol`; receipts stay in RAM only (never URLs, logs, analytics or disk); no personal/device data on wire; strict schemas. | `PROJECT.md` ("yaarian" rules, "Privacy"); `docs/threat-model.md` TB1, TB5; `packages/shared/src/consent.ts:69-75` |
| Cross-device turn-off (`F-T-028-1982`) is an accepted M1 limit (one session per account; no login route). Multi-session login must redesign it. | `D-142 (a)` (answers `D-137`); `tasks/M1-plan.md:146-147` |
| Only the `D-111` mobile test list may change without a new decision; `#94`/`#95` stay paused and unparking `ConsentToggle`/`Call` waits on T-029 and human approval. | `D-111`, `D-126`, `D-136`, `D-143`, `D-239` (PENDING); `tasks/T-029.md:5-6` |
| `@yaarian/shared` is orchestrator-locked; no new npm packages without supply-chain review; PRs target `<= ~400` changed lines (with tests) and `<= 1` critical area. | `PROJECT.md` ("Reviews", "Dependencies", "Interface lock"); `docs/review-protocol.md` §1 |

## 2. The real starting point on `main` (`b37e3d0`)

**Backend:**
- **Shared contracts (`packages/shared/src/`):** `consent-ordered.ts:24-102` exports `CONSENT_WRITER_HEADER` (`"consent-writer"`, line `39`),
  `OrderedConsentUpdate` (`42-52`), `OrderedConsentOffer` (`59-71`), `OrderedConsentReply` (`77-81`), `OrderedConsentConflict` (`83-102`;
  reasons `duplicate | sequence | unseen | era | warmup`), and `orderedConsentFixtures` (`120-135`). `signaling.ts:109-120` exports
  `SIGNALING_PROTOCOL_VERSION_V3 = 3` and `ServerEventV3` (`yaarian.v3`). `common.ts:18-19` bounds opaque ID random bodies to `22..64` chars.
- **Activation & slots (`services/backend/src/`):** `config.ts:41` sets `DB_VIEWER_SLOTS = 2` per account; `admission.ts:11-62,76-93` holds a
  viewer slot until the handler settles (the full `2 s` hold on v3). `config.ts:67,97` defaults `CONSENT_V3_ENABLED` to `false` and rejects
  `"true"` outside `development`/`test` (`D-182`). When enabled, `app.ts:151,157` wires `orderedDelivery(services)` into `registerEvents`
  (`delivery.ts:63-69,356-373`, requiring `[protocol, sessionToken]`) and mounts `registerConsentV3`.
- **W5 `2 s` release (`auth/deadline.ts`, `consent/v3.ts`, `delivery.ts`):** `markIngress` stamps `REQUEST_BUDGET_MS = 2_000` before body read
  (`deadline.ts:6,25-29`). `v3.ts:41,44-60,187-234` caps transactions at `statementCapMs: 1_500`, `lockCapMs: 1_000` (`503 internal` on budget
  expiry; a cut-off `COMMIT` has unknown outcome per `backend/README.md:151`), and holds `GET`, `PUT`, `POST /confirm`, and pre-handler errors
  (`onSend`, `v3.ts:193-197`) until `t + 2,000 ms`—except when the client's own upload exceeds `2 s` (`D-195`, `F-T-030-1242`;
  `backend/README.md:155`). `changeWithin` (`delivery.ts:328-335`, `v3.ts:218-219`) queues the writer's v3 echo after `COMMIT` and release.
- **Write ordering (`consent/ordering.ts:44-130`, `v3.ts:88-102,150-165`, `off.ts:32-34`):** Every v3 route fences `consent_era` `FOR SHARE`
  (`era.ts:132-137`), takes shared `A`/`P` keys (plus shared `C` and live calls `FOR KEY SHARE` on `OFF`), and locks only the viewer's
  `consent_owners` and `consent_writers` rows `FOR UPDATE`—never the friend's rows. `decideOrderedConsent` checks `era` (`93`), `consent_ops`
  `duplicate` (`94-95`), and `writeSeq <= high` `sequence` (`96`) before mutating; commits `high` and `op` (`98-103`); on `ON` rejects
  `base > ownVersion` or another writer's `last_off > base` (`unseen`, `106-109`) and `!warmedUp` (`warmup`, `110`); never checks `base` or
  `warmedUp` on `OFF`; increments `own_version` even on no-op, bumps `write_stamp` on real change (`116-120`), and sets `last_off` on `OFF`
  (`121-124`). M1 has no login route: `POST /v1/accounts` is the only `INSERT INTO sessions`, with 30-day expiry (`auth/routes.ts:38-58`, line `46`).
- **Receipts, watermark, rises, restore (`receipts.ts`, `v3.ts`, `notice.ts`, `era.ts`, `limits.ts`):** `receipts.ts:6-43` seals 256-byte
  padded AES-GCM records (`CONSENT_RECEIPT_TTL_SECONDS = 60`, `consent.ts:69`) under an HKDF per-era key (`arrivedAt` on REST/echo; dispatch
  time in `orderedDelivery.mint`, `v3.ts:139-148`). `POST /v3/.../confirm` rate-limits at `60/min` per account (`limits.ts:6`, `v3.ts:230`),
  rejects invalid/wrong-era/superseded receipts with `409 conflict` (`174,178`), rejects `expiresAt <= arrivedAt + 2_000` with
  `410 receipt_expired` (`177`), advances `confirmed_revision` only when the 3-bit projection changes (`179`), and rotates `generation + 1`
  (`181`). `NoticeQueue` (`notice.ts:170-171,186-207`) emits mutual rises after `COMMIT` and is silent on `OFF`. `enforceEraBarrier`
  (`era.ts:71-90,114-124`; `D-180`) wipes `consents`, `consent_ops`, and `consent_writers`, zeroes `consent_owners` counters, and bumps `generation`.
- **T-029 and open v3 bugs on `main`:** S5b (`#164`) and S5c (`#170`) are merged: legacy `consent/routes.ts:71-108,144-194` uses pair keys
  (`keyedActiveFriendship`, `offFriendship`, `pairFacts`) and no longer calls `lockAccounts`. `lockFriendship`/`activeFriendship` remain defined
  in `friends.ts:67-85` (`lockAccounts` at `70`) with no non-test callers on `main`. S5d-1 (PR `#171`) is in review and S5d-2 is in progress.
  **Pre-existing v3 bugs being fixed on branch `agent/T-030-v3-mint-facts`:** `F-T-030-1901` (`orderedDelivery.mint` reads `own_version`,
  toggles, and `generation` in separate statements without the owner row lock, `v3.ts:113-118,141-146`, risking a stale value sealed under a
  new generation) and `F-T-029-2461` (v3 socket delivery can send a stale offer after waiting on the session row). Both gate M5.

**Mobile client on `main`:**
- `ConsentToggle` and `ConsentSync` are parked (`apps/mobile/__tests__/parkedModules.test.ts:7`); `SignedInApp.tsx:132` passes `null` consent
  into `startCallHandler` (`calls/callScope.ts:61-70`).
- `api/client.ts:249-288` has v1/v2 consent calls only, with no timeout; `api/errors.ts:17,53-56` parses strict `{ error }`, collapsing v3's
  5-field `409 OrderedConsentConflict` into `ApiError("internal", 409)`.
- `SignedInApp.tsx:73-99` connects only `yaarian.v1` (`events/eventSocket.ts:28-48`), refreshes calls on socket `open`, and does not wire
  `watchForeground` (`calls/refreshTriggers.ts:15-20`).
- `sync/resource.ts` (378 lines): `Resource` has one importer (`viewmodel/consentSync.ts:6`); `defaultSchedule` (`56`) has two more
  (`calls/callScope.ts:6`, `sync/sessionScope.ts:11`). `session/sessionStore.ts:20,223-256,332` owns device-only SecureStore (`yaarian.cleanup`).

## 3. Client state and the ONE display and write rule

> **Mandatory OFF rule:** A tapped `OFF` is persisted to the device journal **before anything else happens** (including while an `ON` is in
> flight), stays stored until the server's reply (`200` or `409 duplicate` matching `era`) settles it, and is resent by the app itself starting
> at app open. The app **never** shows a settled `OFF` while the server may still be `ON`.

**Durable journal per `(accountId, friendshipId)`:** Written through `SessionStore`'s serial queue (`sessionStore.ts:223-236`) in device-only
`expo-secure-store` (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`, `sessionStore.ts:20`). Pure reads write nothing; taps write the journal **before**
dispatching `fetch`. Receipts never touch disk. Keys: `yaarian.consentIndex.<accountId>` (array of IDs) and
`yaarian.consent.<accountId>.<friendshipId>` holding `{ installId, era, writer, nextSeq, knownVersion, pending }`, where `pending` is
`{ op, writeSeq, base, era, enabled } | null`.
- **Measured JSON sizes:** `152 B` idle (`nextSeq: 1, knownVersion: 0`) and `239 B` pending (`nextSeq: 2, knownVersion: 1, enabled: false`),
  ~`154 B`/`243 B` with 2-digit counters. An index of 50 IDs is `1,501 B` (22-char random IDs), `1,601 B` (24-char), or **`3,601 B` at the
  schema max of 64 chars** (`common.ts:19`), exceeding a 2 KB per-item ceiling.
- **Limits & failures:** Cap at 50 **settled** IDs (evict oldest settled only). A 51st friendship when all 50 entries are unsettled must **never**
  refuse or drop an `OFF` (§10 design question 4). An unreadable index leaves entries that sign-out cannot enumerate; `SessionStore.clear`
  must still delete all keys known in RAM and report cleanup failure.
- **Local-storage disclosure:** Someone who can read device secure storage sees which friendships the user changed, how often
  (`nextSeq`/`knownVersion`), and any unfinished `ON` or `OFF` (`pending`). It contains **no** friend toggle and **no** receipts.

**In-memory state per `(SessionScope, friendshipId)`:** `C` (`{ friendshipId, mine, mutual, warmedUp, revision } | null`),
`confirmedOwnVersion`, `era` (`number | null`), `writer` (`UUIDv4`), `nextSeq` (`>= 1`), `knownVersion` (`>= 0`), `readSeq`, `flyingReads`,
`queuedRefresh`, `doubtAt` (`number | null`), `supersededRun` (`0..3`), `confirmQueue` (1 active `POST /confirm` + `62 s` monotonic receipt
memory; exposes `unresolved`, `foreign`), `activePut` (`{ tuple, attemptId, inFlight, retrying } | null`), `queuedTap` (`{ enabled, base } | null`),
`settledWrite` (`{ mine, at } | null`, kept after `409 duplicate` until a covering confirmed `GET`), `replyRecord` (`{ mine, receipt, at } | null`),
`seenSincePut`, `views` (`>= 0`), `retired`, `finishing`, `closed`, `notice`, `loadError`.

**THE ONE RULE:**
- **Shown:** `C` updates only on a same-era `POST /confirm` with `revision > C.revision` (or any revision when `C === null`). Let `ownPending`
  hold when `queuedTap`, `activePut`, `settledWrite`, or `replyRecord` is non-null.
  - **Unknown before first confirmed read (`F-T-028-2103`):** While `C === null` and `!ownPending`, `checked` is `null` (indeterminate,
    **never** `false` / `OFF`), `checking` is `true`, `canCall` is `false`, and `WARMUP_LOCKED_TEXT` (`viewmodel/consent.ts:25-26`) is **not**
    shown. Whether `OFF` may be tapped while `C === null` is §10 design question 1.
  - Otherwise `checked = queuedTap?.enabled ?? activePut?.tuple.enabled ?? settledWrite?.mine ?? replyRecord?.mine ?? C!.mine`, and
    `checking = !retired && (C === null || doubtAt !== null || confirmQueue.unresolved > 0 || activePut?.retrying === true || settledWrite !== null)`.
  - `"you can both call"` and `canCall` hold **iff** `!retired && C !== null && C.warmedUp && C.mine && C.mutual && !checking && !ownPending`.
- **Sent (at most one `PUT` in flight; client caps concurrent consent requests per account and gives `OFF` priority for `DB_VIEWER_SLOTS`, `F-T-028-2106`):**
  - On `flip(false)` (`OFF`): **store `nextSeq` + `pending` on disk immediately at the tap, even while an `ON` is in flight (`F-T-028-2101`).**
    Never collapse and never wait for `confirmQueue.foreign`. If no `PUT` is in flight, dispatch at once; if an `ON` is in flight, `OFF` waits
    to dispatch until it returns (or is aborted at sign-out). After **every** `await` before `fetch`, re-check `closed`, `retired`, `era`, and
    whether a **newer tap** arrived (so an `ON` is never sent after `OFF`). If the SecureStore write fails on `OFF`, send immediately in RAM
    (§10 design question 3 on `writer` choice), set `notice` (`"turn-off could not be saved on this device"`), and keep `checking: true`.
  - On `flip(true)` (`ON`): wait while `confirmQueue.foreign > 0`; collapse iff `replyRecord?.mine === true && doubtAt === null && !activePut &&
    !settledWrite && seenSincePut` holds only `replyRecord.receipt`. If SecureStore write fails on `ON`, fail closed with `notice` without sending.
    Offline `ON` tapped while an `OFF` is still unsettled: §10 design question 2.

**Every `PUT` reply outcome (`F-T-028-2102`):**

| Reply | Action on `pending` (disk), state, and display |
|---|---|
| `200 OrderedConsentReply` (`era === currentEra`) | Update `high`, `knownVersion = max(knownVersion, offer.ownVersion)`. Clear `pending` from disk. If receipt is not in `62 s` memory (`F-T-028-1803`), set `replyRecord` and enqueue `"reply"` confirm; keep `checked` at `offer.mine` with `checking` until confirmed. |
| `409 duplicate` (`era === currentEra`) | Means **my latest write (`op`) already committed** (`ordering.ts:94-95` checks `consent_ops` before `sequence`). Update `high`/`knownVersion`, clear `pending` from disk, set `settledWrite = { mine: tuple.enabled, at: readSeq }`, keep `checking: true` showing `tuple.enabled` (never fall back to older `C`!), and run a covering confirmed `GET`. `settledWrite` clears only on a covering same-era confirmed `GET` (`seq > settledWrite.at`) or next `PUT` dispatch. |
| `409 sequence` | Server already accepted a higher `writeSeq` from this `writer` (`ordering.ts:96`). On the latest intact tap, rotate `writer` + `op` once at `writeSeq = 1` (keeping frozen `base` on `ON`; `0` on `OFF`), persist, and retry immediately. Second consecutive `sequence`: retire with `doubtAt` + `notice`. |
| `409 unseen` (`ON` only) | Server recorded `high`/`op` and refused `ON` (`ordering.ts:106-109`). Clear `pending`, retire `activePut` (no auto-rebase), set `doubtAt = readSeq`, run fresh confirmed `GET`. |
| `409 warmup` (`ON` only) | Server recorded `high`/`op` and refused `ON` (`ordering.ts:110`). Clear `pending`, retire `activePut`, set `doubtAt`, show `notice`. |
| `409 era` (or `200`/WS event with `era !== currentEra`) | If `era < currentEra`, ignore as stale. If `era > currentEra`, run W4 era reset: clear `C`, counters, receipts, timers; rotate `writer` (`nextSeq = 1`); drop pending/queued `ON`; carry unsettled `OFF` at `{ writer, op: new, writeSeq: 1, base: 0, era }`; mark `doubtAt`; read fresh (`F-T-028-2115`). |
| `400` | Unrecoverable refusal. Retire `activePut`, clear `pending`, keep prior `doubtAt`, show `notice` (if `OFF`, state turn-off could not be applied; never show settled `OFF`). |
| `401` | Session ended. Call `scope.close()` synchronously with **no** drain (`F-T-028-1804`); report possible undelivered `OFF` to user. |
| `404` | Friendship gone/blocked/peer inactive. `retired = true`, abort, delete journal entry, publish `canCall: false` (`F-T-028-1805`). |
| `429`, `503`, other `5xx`, `network` / `10 s` abort, malformed reply or malformed `409` | **Unknown outcome.** Keep `pending` on disk, mark `doubtAt = readSeq`, keep `checking: true`, retry the **identical** tuple (`1..30 s` backoff + wake on reconnect/foreground), even detached. |

**`GET` and `POST /confirm` outcomes:** `GET` with no offer sets no `doubtAt`, sets `loadError` only if `C === null`, and backs off `1..30 s`
when `seq > doubtAt`; `GET` `200` enqueues confirm synchronously (`F-T-028-1822`); `POST /confirm` `409 conflict` / `410 receipt_expired` /
loss marks `doubtAt` and recovers via `GET` (`3` immediate repeats then `1..30 s`); `401`/`404` behave as above.

**Other lifecycle rules:**
- **App start replay (`F-T-028-2104`):** When `SessionScope` opens (not when chat opens), read `yaarian.consentIndex.<accountId>` and start a
  detached `OrderedConsentSync` for every entry with a pending `OFF` (and pending `ON` only under §10 Q3(b)). If `installId` mismatches or the
  entry is corrupt, mint a fresh `writer` (`nextSeq = 1`) and drop stale `pending`.
- **Reconnect & foreground:** Every socket `open` (including the first, `F-T-028-1810`) and `AppState` `"active"` calls `scope.resync()`:
  rechecks monotonic deadlines, wakes `PUT` retries, marks `doubtAt = max(doubtAt, readSeq)`, and runs `<= 1` active + `1` coalesced `GET`.
- **Sign-out drain (`F-T-028-2105`):** Stop confirms, reads, and non-`OFF` journal writes. At drain start: (1) cancel retry backoff on any
  unsettled `OFF` and send it **once** immediately; (2) if an `ON` is in flight behind a newer unsettled `OFF`, abort the `ON` so it cannot
  consume the `5 s` drain (`OFF` on the same `writer` with higher `writeSeq` fences a late `ON` via `ordering.ts:96`), and send the `OFF` once;
  (3) erase `yaarian.consent.<accountId>.*` then `yaarian.consentIndex.<accountId>` (`SessionStore.clear`) **after** the drain reads/attempts
  pending `OFF`s, not in parallel beforehand; (4) if any `OFF` did not settle (`200`/`409 duplicate`), **tell the user** explicitly (§10 Q6).
- **Dedup, late replies, clock, re-entrancy:** `ConfirmQueue` deduplicates for `62 s` monotonic (`F-T-028-1802`), promotes a matching WS echo
  keeping `at` (`F-T-028-1806`), and keeps `"reply"` out of recovery discard. `replyRecord` clears on its own confirm, a confirmed `GET` with
  `seq > replyRecord.at`, or next `PUT` dispatch (`F-T-028-1821`). Client never compares `Date.now()` to server time. Transitions update
  `this.snapshot` before one `flush()` loop; re-entrant listener calls mark `dirty = true`, break the loop on `this.snapshot !== published ||
  this.closed`, republish, and call `dispatch()` once.

**Every case where an `OFF` can still be lost (and what the user sees):**
1. **Sign-out** (drain timeout at `5 s`, offline, or failed send before journal erasure): user sees a post-sign-out notice that the turn-off
   could not be delivered (M1 has no login route, `auth/routes.ts:38-58`, so the friend may still call until the session expires or is blocked).
2. **Session end (`401`) or 30-day session expiry (`auth/routes.ts:46`):** synchronous `scope.close()`, no drain; same notice to the user.
3. **SecureStore write failure followed by app kill/restart before settlement** (or late old-`writer` `ON` if rotated; §10 Q3): user sees
   `"turn-off could not be saved on this device"` and `checking: true` while running.
4. **Corrupt entry, unreadable index, or `installId` mismatch on restart:** entry cannot be restored; user sees unknown state (`C === null`),
   never a false settled `OFF`.
5. **`400` or repeated `409 sequence` rejection:** cannot succeed on retry; user sees an error notice, never a settled `OFF`.

## 4. Schedule walk (corrected rule)

| Schedule | Final server value | Shown value | Can an `OFF` be lost / gap |
|---|---|---|---|
| Lost reply, then retry | The tapped value | Tapped value with `checking: true` (`settledWrite` on `409 duplicate`, never older `C`) until covering confirmed `GET` | **No** (assuming app stays alive or restarts online with intact journal). |
| Late reply after a newer tap | The newer tap (`ordering.ts:96` rejects lower `writeSeq`) | The newer tap (with `checking: true` until settled & confirmed) | **No.** |
| Two devices of one account | `OFF` beats an unseen `ON`; late `OFF` also undoes a newer `ON` | Follows after event or resync | **No** (fails closed). Unreachable in M1; accepted in `D-142 (a)`. |
| `OFF` tapped while `ON` is in flight | `OFF` (`OFF` stored at tap; higher `writeSeq` on same `writer`, no `base` check) | `OFF` (`checking: true`) at once; never settled before server settles | **No** (even if killed mid-flight, app start replays stored `OFF`). |
| Killed with unfinished `OFF`, restarted offline for a day | `ON` while offline; `OFF` once reconnected (sent at app start, no chat open needed) | `OFF` (`checking: true`) when viewed; never settled while offline | **No** across offline gap (unavoidable server lag while unreachable). |
| Era change (REST `200`/`409` or WS `consent.updated` with `era > currentEra`) | `OFF` (reset by `enforceEraBarrier`; carried `OFF` at `writeSeq: 1, base: 0, era`) | Unknown/`checking` during reset, then settled `OFF` after confirm | **No.** |
| Sign-out during a write | `OFF` if drain finishes within `5 s` online (retrying `OFF` sent once; hung `ON` aborted); else old server value | Signed-out screen + explicit notice if any `OFF` did not settle | **Yes**, if offline, drain exceeds `5 s`, request fails, or `ON` was on an unfenced `writer` after storage failure; user is told. |
| Listener calls block or destroy | Unchanged by client (block removes friendship/consent server-side) | `canCall: false` at once (`retired`/`closed`) | **No** (block removes consent server-side; close without block keeps stored `OFF` for next start). |
| `OFF` tapped twice quickly | `OFF` (tap 1 `writeSeq = k` and tap 2 `k + 1` never collapse; higher `k + 1` fences `k`) | `OFF` (`checking: true`) until the newest `OFF` settles and confirms | **No.** |
| `OFF` tapped, then `ON` tapped while offline, then app is killed | **Fail-closed (keep `OFF` until settled):** `OFF` after restart online. **If `ON` supersedes `OFF`:** unchanged server value under Q3(a) (no old `ON` resent). | **Fail-closed:** `OFF` (`checking: true` -> settled). **If superseded:** unknown -> server value on confirm. | **No** under fail-closed; **superseding is an open design question (§10 Q2)** because `OFF` had not settled. |
| Device's storage write fails | On `OFF`: `OFF` if app stays alive & request settles; `ON` if killed before reply (or raced by old-`writer` `ON` if rotated). On `ON`: unchanged (not sent). | On `OFF`: `OFF` (`checking: true`) + `"could not be saved"` notice. On `ON`: previous state + notice. | **Yes** on `OFF`, if killed before reply settles (or raced after `writer` rotation; §10 Q3). |
| Server answers `503` | Unchanged while `503` persists (or committed if `COMMIT` cut off); tapped value once identical retry settles | Tapped value with `checking: true` until `200`/`409 duplicate` + covering confirmed `GET` | **No** (stays stored and retries; only lost in the universal cases above). |

## 5. Options and recommendation

| Option | Summary | Failure modes and costs |
|---|---|---|
| **A. Patch `#95` + `#94` stack to v3** (`Resource` -> `RevisionResource` -> `ConsentSyncV2` + `ConfirmQueue`) | Keep `D-143` baseline (`#106` §11.5 items 2–3): layer v3 nonces, retries, era resets, and journal onto `RevisionResource`. | **High review-loop risk (`docs/lessons.md` Part C #1).** Four stateful classes split ownership across `await`s (`1821`, `1822`, `1901`–`1908` occurred at their seams). `RevisionResource` has no other caller. `#94` predates `calls/` in `SignedInApp.tsx:73-99,132`. |
| **B. Flat v3 `OrderedConsentSync` + `ConfirmQueue` + `ConsentJournal` (RECOMMENDED, subject to `D-239`)** | Leave `sync/resource.ts` and v1 `ConsentSync` untouched. One single-owner v3 state machine per friendship + adapted `ConfirmQueue` + SecureStore journal. | Zero inheritance seams, zero async gap between `GET` and `ConfirmQueue`, zero `@yaarian/shared` edits, zero new packages, existing v1 tests untouched. Shares the 2 `DB_VIEWER_SLOTS` per account (`config.ts:41`; `F-T-028-2106`), mitigated by a per-account client request cap with `OFF` priority. Costs ~`152–239 B` per toggled friendship. |
| **C. REST-only v3 sync** (variant: WS `consent.updated` acts as a **hint** triggering `GET` + `POST /confirm`, no `promote` or event-receipt confirm) | Drop live receipt confirmation and `promote`; re-read via `GET` + `POST /confirm` on hint, attach, reconnect, foreground (no idle poll needed). | **~`4 s` minimum latency** (`2 s` `GET` + `2 s` `confirm`, `v3.ts:49-60`) vs ~`2 s` for Option B. (With 30 s polling instead of hints, confirm rate is only `2/min` of the `60/min` cap in `limits.ts:6`, and `generation` rotation never fails `PUT`s—only older receipts; both B and C share the 2 `DB_VIEWER_SLOTS`.) **Strongest argument against C:** it still needs the journal, tap-time `OFF` persistence, retries, conflicts, and era handling—saving only event-confirm/`promote` code while doubling latency and requiring a change to `D-111` (addendum line `337`). |

**Slot budget (`F-T-028-2106`):** Real `Admission` (`admission.ts:11-62`) holds each v3 slot for the `2 s` release. In Option B, an `OFF` arriving
50 ms after a `GET` and a `confirm` can be admitted with only ~47 ms of its `2 s` budget left; the 3rd and 4th of four simultaneous `PUT`s
get ~1 ms, making `503` + retry likely (calls and chat share the same 2 slots). Client mitigation: serialize/cap consent requests per account
and dispatch `OFF` ahead of reads, confirms, and `ON` (§10 design question 5).

## 6. Phases, timers and late-result rules

| Phase / timer | Clock start (monotonic) | Total bound | What a late result or expiry does |
|---|---|---|---|
| HTTP request (`GET`, `PUT`, `POST /confirm`) | `fetch` dispatch (`api/client.ts:131`) | `10_000 ms` (headers + body; server releases at `t + 2_000 ms`, `v3.ts:49-60`, except slow client uploads per `D-195`) | `AbortController.abort()` settles attempt as `ApiError("network", 0)`; late reply with old `attemptId` is dropped. Server may still commit (`PUT` keeps `pending` and retries same `op`; `confirm` marks `doubtAt`). |
| Confirm queue (`ConfirmQueue`) | Job becomes `active` | `10_000 ms` via `POST /confirm` `AbortSignal` (1 active per friendship) | Fails active job once, marks `doubtAt = job.arrivedAt`, remembers receipt for `62_000 ms`, pumps next job. |
| Receipt dedup memory | Receipt leaves queue | `62_000 ms` (`60 s` TTL + `2 s` release margin; never count-evicted) | Duplicate within `62 s` dropped (or promoted if `PUT` reply matches pending echo); after `62 s` server returns `410`. |
| Superseded read repeat + backoff | Covering `GET` (`seq > doubtAt`) fails | `3` immediate repeats (`0 ms`) on `confirm` `409`/`410`, then `1_000..30_000 ms` doubling | Cleared **only** by same-era `GET` (`seq > doubtAt`) whose `POST /confirm` succeeds. Late `GET` (`seq <= doubtAt`) may advance `C`, never clears `doubtAt`. Paused detached. |
| Ambiguous `PUT` retry backoff | `PUT` gets `network`, abort, `invalid_response`, `429`, `503`, `5xx` | `1_000..30_000 ms` doubling (woken on reconnect/foreground; runs detached) | Re-sends identical tuple until `200`, valid `409`, `400`, `404`, `401`, era reset, or superseding tap (on `OFF`, see §10 Q2). |
| Sign-out drain (`SessionScope.drain`) | `AuthController.signOut()` (`sessionScope.ts:78-97`) | `5_000 ms` (`SIGN_OUT_DRAIN_MS`) | Cancels retry backoff on unsettled `OFF` and aborts hung `ON` behind it; sends newest unsettled `OFF` once; at `5_000 ms` (`0 ms` on `401`) closes and notifies user if `OFF` did not settle. |

## 7. Two-run privacy argument

Compare two runs differing only in friend F's private toggle when viewer V is not entitled to see mutual consent: **(I)** `V.mine = false` while
F stays `false` vs toggles `false -> true -> false`; **(II)** `V.mine = true` while F stays `false` vs silently revokes `true -> false`.
1. **Wire inputs:** When `V.mine = false`, `v3.ts:125` projects `mutual: false`, `NoticeQueue` emits nothing (`notice.ts:170-171,194`),
   `ownVersion`/`high` count only V's writes (`ordering.ts:44-54,116-120`), `revision` moves only when V's 3-bit projection changes
   (`v3.ts:179`), and receipts are 256-byte random-nonce AES-GCM ciphertexts (`receipts.ts:27-43`). Delayed mutual rises still current mint
   fresh receipts at dispatch (`v3.ts:139-148`, `D-116`, `F-T-028-1501`), once `F-T-030-1901` and `F-T-029-2461` are fixed.
2. **Timing:** `v3.ts:49-60,177,193-197` releases every `GET`, `PUT`, `POST /confirm`, and error at `t + 2,000 ms` (except V's own slow upload,
   `D-195`), seals REST receipts at `arrivedAt + 60 s`, checks expiry at `arrivedAt + 2 s`, and locks zero friend consent rows. Account-row
   lock coupling is closed on `main` for consent/calls (S5b/S5c); remaining T-029 slices (S5d-1/S5d-2) gate M5.
3. **Requests, UI, logs, disk:** Write dispatch never reads unconfirmed `mutual`. UI shows `"you can both call"` and `canCall` only when
   confirmed `mine && mutual && warmedUp && !checking && !ownPending`. Zero client logs; receipts stay in RAM; SecureStore stores only V's
   counters, random UUIDv4 nonces (`consent-ordered.ts:18-20`), and V's own `pending` write.

## 8. Per-module disposition of `#94` and `#95`

| Module / tests in `#95` and `#94` | Disposition | Reason |
|---|---|---|
| `src/sync/confirmQueue.ts` (`#95` 193 lines) | **KEEP (adapt)** | Sound FIFO confirm queue with `60 s+` receipt memory (`1802`), `promote` (`1806`), `releaseQueued` (`1701`). Add `AbortSignal`, `at`, `hasSettled`, `resetForEra`; keep `"reply"` out of recovery discard. |
| `src/sync/resource.ts` diff (`#95`), `src/sync/revisionResource.ts` (`#95`/`#94`, 178 lines) | **DROP** | Keep `main`'s `resource.ts` (378 lines) untouched for v1 `ConsentSync` until M6. Avoids the split-owner bugs (`1821`, `1822`, `1901`–`1908`). |
| `src/viewmodel/consentSyncV2.ts` (`#94`, 262 lines) | **REWRITE** | Replace with flat v3 `src/viewmodel/orderedConsentSync.ts` + `src/sync/consentJournal.ts`. |
| `src/viewmodel/consentSync.ts`, `src/sync/sessionScope.ts` (`#94`) | **KEEP (adapt)** | Route protocol `3` -> `OrderedConsentSync`, `1` -> `ConsentSync`; add `resync()`, `accountId`, and app-start pending-`OFF` replay. |
| `src/SignedInApp.tsx`, `App.tsx` (`#94`) | **REWRITE** | Re-wire on `main`'s `calls/` runtime (`SignedInApp.tsx:73-99,132`) in M5. |
| `confirmQueue.test.ts` (209), `s3-astra-95.test.ts` (36) | **KEEP (adapt)** | Direct `ConfirmQueue` tests (`1801`, `1802`). |
| `receiptHarness.ts` (257), `consentReceipts.test.ts` (531), `delta.test.ts` (193), `consentFixPass.test.ts` (139), `s3-astra-94.test.ts` (136), `consentV2Wiring.test.ts` (134), `readSettlement.test.ts` (75), `s3-astra-open.test.ts` (49), `s3-r2-astra-95.test.ts` (34), `s3-r2-astra-94.test.ts` (20), `s3-r2-astra-ui.test.ts` (14) | **PORT to v3 (split across stacked PRs)** | Measured line counts on `#94` total `1,582` lines; split into `M3c`–`M3g` (`<= 400` lines each) per §9. |
| `#94` edits to existing v1 test files | **DROP edits** | Orchestrator decision (§10): existing v1 test files stay untouched; v3 suites go in new `orderedConsent*.test.ts` files. |

## 9. Slice plan (`<= ~400` changed lines with tests per PR; 0 critical areas for M1–M5)

Mobile slices touch `apps/mobile/**` (no `ship/critical_paths.txt` globs; reviewed per `D-126`). Measured baseline line counts come from `#94`
(`8a20bf1`); remaining counts are estimates. `M1`–`M4c` keep `ConsentToggle` parked (`parkedModules.test.ts:7`).
1. **M1 (~320 lines, est.): v3 REST & WS transport.** `/v3/...` paths, `Consent-Writer`, typed `200`/`409 OrderedConsentConflict` (`errors.ts:17`
   unchanged for other routes), `AbortSignal`, `parseServerFrameV3`, `connectEventsV3` (`yaarian.v3`). *Tests:* `orderedConsentContract.test.ts`
   (round-trip `orderedConsentFixtures`, all five `409` reasons, `10 s` body abort, `v: 1|2` rejection, `misc.test.ts` green).
2. **M2a (~402 raw on `#95`): `ConfirmQueue`.** Adapted `confirmQueue.ts` (193) + `confirmQueue.test.ts` (209). *Tests:* `1801`, `1802` (64-offer burst), `1806`, `10 s` abort.
3. **M2b (~296 lines, est.): `ConsentJournal` + logout erasure + `s3-astra-95`.** `sync/consentJournal.ts`, `SessionStore.deleteKeys` cleanup under
   `yaarian.cleanup` (`sessionStore.ts:241,332`), and `s3-astra-95.test.ts` (36). *Tests:* `installId` mismatch, 50-settled cap + 51st unsettled `OFF`,
   unreadable index, crash-safe logout preserving a new session (`A5e`), post-sign-out save no-op.
4. **M3a (~380 lines, est.): `OrderedConsentSync` reads, confirms, display, re-entrancy.** Unknown `C === null` state (`2103`), `flush()`
   re-entrancy, detach/retire/close. *Tests:* `1801`, `1804`, `1805`, `1807`, `1808`, `1811`, `1822`, `1901`, `1909`, `2103`, listener re-entrancy.
5. **M3b (~380 lines, est.): `OrderedConsentSync` writes, retries, conflicts, eras, drain.** Tap-time `OFF` persistence (`2101`), `409 duplicate`
   (`2102`) and all other replies, `503`/storage failure, WS + REST era reset (`2115`), sign-out drain (`2105`), per-account request cap with
   `OFF` priority (`2106`), `consentSyncFor` protocol `3`. *Tests:* `1803`, `1821`, `1902`/`1921`, `1903`–`1905`, `1908`, `1941`–`1943`/`1961`,
   `2041`–`2043`, `2101`, `2102`, `2105`, `2106`, `503`.
6. **M3c (257 raw): v3 `receiptHarness.ts`.** Ported test harness only.
7. **M3d (~341 raw; `266 + 75`): Ported `consentReceipts` part 1 + `readSettlement.test.ts`.** Core receipt/confirmation/lost-reply schedules.
8. **M3e (~333 raw; `265 + 34 + 14 + 20`): Ported `consentReceipts` part 2 + `r2` Astra probes.** `s3-r2-astra-{95,ui,94}.test.ts` on v3.
9. **M3f (332 raw; `193 + 139`): Ported `delta.test.ts` + `consentFixPass.test.ts`.** Delta and fix-pass schedules on v3.
10. **M3g (319 raw; `136 + 49 + 134`): Ported `s3-astra-94`, `s3-astra-open`, `consentV2Wiring`.** Wiring and open-schedule probes on v3.
11. **M4a (~350 lines, est.): v3 model server (`orderedReceiptServer.ts`, W1–W5) + `S1` tests.**
12. **M4b (~350 lines, est.): Finite schedule explorer + `#106` seeds `a`–`k`.** Serial phase-B drain (50 rounds / 1,000-step guard, `1944`/`1945`/`1962`).
13. **M4c (~300 lines, est.): Paired silent-revoke equivalence (`R12`, `R13`).** Split further if seed groups exceed `400` lines.
14. **M5 (~360 lines, est.): Production `yaarian.v3` wiring, app-start replay & unparking.** Wire `SessionScope` (`consentProtocol: 3`,
    `resync()`, **app-start index replay for pending `OFF`**, `2104`), post-sign-out undelivered-`OFF` notice, `App.tsx`, `SignedInApp.tsx`
    (`connectEventsV3`, `watchForeground`, `block.applied`, `ConsentToggle`, gated `startCallHandler` at `SignedInApp.tsx:132`), and unpark
    (`parkedModules.test.ts:7`). *Hard gates before M5:* **(a)** T-029 complete on `main` (S5b/S5c landed; S5d-1 PR `#171` and S5d-2 remaining +
    real-Postgres `2044`/`2081` paired tests green), **(b)** `F-T-030-1901` fixed (branch `agent/T-030-v3-mint-facts`), **(c)** `F-T-029-2461`
    fixed (branch `agent/T-030-v3-mint-facts`), **(d)** separate backend CRITICAL PR disabling legacy v1/v2 consent routes and enabling
    `CONSENT_V3_ENABLED` outside dev/test (`config.ts:67,97`; `#106` §11.5 item 4), and **(e)** human unpark go (`D-143`, `D-053`, `D-117`,
    `D-239`). *Tests:* `1810`, foreground resync, `block.applied`, app-start `OFF` replay without opening chat (`2104`), sign-out notice (`2105`).
15. **M6 (cleanup, after gate (d)): Remove dead v1 consent code (`F-T-028-2115`).** Move `defaultSchedule` (`sync/resource.ts:56`) to a small
    shared helper; delete unreachable v1 `ConsentSync`, `sync/resource.ts`, and v1 consent tests once v1/v2 routes are disabled.

## 10. Decisions for the human (`D-239` PENDING) and open design questions

**Questions 1 and 2 are `D-239` (PENDING; human has not yet answered).** Question 3 follows once this corrected design passes review.

1. **Which design should the phone app use to keep the "Calls with this friend" switch in step with the server? (`D-239` Q1)**
   The server now orders consent changes (version 3). Two paused older PRs (`#94`, `#95`) targeted version 2; the plan accepted on 20 December
   (`D-143`, baseline `#106` at `1f06999` §11.5 items 2–3) was to rework `#95` and `#94`. Users cannot reach the switch today.
   - **(a) RECOMMENDED:** Write one new, simpler component for version 3, reuse the parts of `#95` that held up, and close `#94` and `#95`
     (branches kept). **This changes the accepted `D-143` plan** and avoids the split between classes where most review findings occurred.
   - **(b):** Keep the accepted plan: rework `#95` and `#94` for version 3. Reuses more code, but keeps that split.
   - **(c):** Smaller version of (a) that re-reads the server after each live update (~`4 s` to show instead of ~`2 s`). Saves little code and
     needs a change to `D-111`.
2. **When may work on the paused app code start again? (`D-239` Q2)**
   `D-143` paused app work until the human says otherwise. The switch stays hidden until T-029 is done in every option.
   - **(a) RECOMMENDED:** Start after this corrected design passes review, only on code no screen uses. Showing the switch needs a separate yes
     after T-029, the fix for `F-T-030-1901` (with `F-T-029-2461` joined to that fix), and the server's move to version 3 are done.
   - **(b):** Wait until T-029 is finished, then start. Less rework risk, but later.
3. **If the app is closed before a change to the switch reaches the server, what should happen at the next start? (`D-142` already settled the
   cross-device case `D-137`/`F-T-028-1982` for M1.)**
   In M1 an account has one session on one phone, so another phone cannot conflict.
   - **(a) RECOMMENDED:** Send an unfinished turn-off again as soon as the app starts. Do **not** resend an unfinished turn-on: show the server's
     value and ask the user to tap again. This **narrows** the accepted `#106` R14 baseline and `D-130 (3)` (which resend both on an intact
     journal and allowed a lost enable only from another session's revoke).
   - **(b):** Resend both. Nothing has to be tapped again, but calls may be turned on by a tap from days ago.
   - **(c):** Resend neither. Simplest, but a turn-off can be lost and calls stay allowed.
   *(In every option a turn-off can still be lost on sign-out, session end/`401`/expiry, or storage failure; see §3.)*

*Orchestrator note (old Q2 dropped, `F-T-028-2108`):* `D-111` requires a new human decision only if an existing listed test must change; option
(a) changes none. The orchestrator keeps existing v1 test files untouched, puts v3 suites in new `orderedConsent*.test.ts` files, and records
in the ledger that v3 follows `#106` R10 (`D-143`) where `D-111` expected an ambiguous write to end after one confirmed read
(`revision-design-addendum-watermark.md:226,331-333`).

**Open questions for the design seat (not chosen here):**
1. May the user tap `OFF` while `C === null` (before the first confirmed read; the server accepts `base: 0`), and if `era` is also `null`, hold it until `era` arrives? (`orderedConsentSync.ts`, `consent.ts`, `ConsentToggle.tsx`)
2. If the user taps `ON` offline while an `OFF` is still unsettled, keep the `OFF` stored until settled (fail-closed) or let `ON` supersede it? (`orderedConsentSync.ts`, `consentJournal.ts`)
3. When SecureStore fails on `OFF`, rotate to a fresh unpersisted `writer` (an in-flight old-`writer` `ON` is no longer fenced by `writeSeq`) or advance `nextSeq` in RAM on the same `writer`? (`orderedConsentSync.ts`, `consentJournal.ts`)
4. For the 51st friendship when all 50 index entries are unsettled (or when 64-char IDs exceed 2 KB), use sharded index keys or send unpersisted with the storage-warning notice? (`consentJournal.ts`)
5. What exact per-account in-flight consent request cap should protect calls/chat from v3's `2 s` slot holds (e.g., 1 active with `OFF` priority)? (`orderedConsentSync.ts`, `sessionScope.ts`)
6. Where and with what exact copy is an undelivered `OFF` shown after sign-out or `401` (given M1 has no login route)? (`authController.ts`, `sessionScope.ts`, `App.tsx`)

## 11. What could not be verified

- **Not run (docs only):** `npm ci`, Jest/Vitest, `typecheck`, `lint`, `bash scripts/check.sh`, real-Postgres `2 s` W5 / `Admission` + DB tests, and device SecureStore per-item byte limits (2 KB ceiling is assumed, not measured on iOS/Android).
- **Not inspected:** unmerged PR `#171` (T-029 S5d-1), in-progress S5d-2, and branch `agent/T-030-v3-mint-facts` (`F-T-030-1901` and `F-T-029-2461` descriptions come from `ship/m1-progress.md` and `v3.ts:113-118,141-146` reading).
- **Not read:** `ship/decisions.md` entries outside `D-111`, `D-130`, `D-137`, `D-142`, `D-143`, `D-184`, `D-195`, `D-239`.
