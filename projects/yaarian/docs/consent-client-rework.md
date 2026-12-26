# Yaarian mobile consent-sync rework (T-028 design, draft, narrow pass after round 2)

Status: design only (`docs/T-028-client-rework-design`, merged with `main` at `0ee72694`). Narrow pass on `F-T-028-2121`, `F-T-028-2122`,
`F-T-028-2123`, and the 11 MINOR corrections (`2124`–`2134`) allowed by `D-270` (applying `D-269` to `D-243`). **`D-239` is answered
(`D-269`):** `Q1 (a)` (`#94`, `#95`, and `#106` are closed with branches kept per `D-266 (a)`) and `Q2 (a)` (app work may start once this
document passes review, only on code no screen uses; showing the switch needs a separate yes). No code or `@yaarian/shared` contract is
changed by this document.

## 1. Question and constraints

**Question.** With `/v3/friendships/:id/call-consent` (T-030) and all of T-029 (`D-265`) on `main`, what is the smallest safe mobile design
for call-consent sync, and what happens to `#94`, `#95`, and `#106`?

| Constraint | Source |
|---|---|
| Call consent is per-friend, private, warmed-up only, and mutual; viewer never sees friend's toggle unless both are on; revoking is silent. | `PROJECT.md` ("yaarian" product rules); `docs/threat-model.md` TB2 |
| **Core OFF invariant:** a person's "turn calls off" is never lost, and never shown as done before the server has it. It is stored on the device before anything else happens, stays stored until a reply matching its `op` settles it, and is resent by the app itself. | Fix pass 1 brief + round-2 narrow pass (`D-270`; closes `F-T-028-2101`–`2105`, `2121`–`2123`) |
| Two-step served-watermark privacy: server sends unnumbered offers with opaque expiring receipts; only `POST .../confirm` assigns a revision. | `D-093`, `D-104`, `D-106`; `projects/yaarian/docs/revision-design-addendum-watermark.md` |
| Dispatch mints a fresh receipt when a mutual rise is still current after the recipient's base moved. | `D-116` (`F-T-028-1501`) |
| M1 WebSocket events are best-effort hints on one backend instance; clients resync over REST on `(re)connect` and foreground. | `PROJECT.md` ("Accepted limitation: M1 delivery model") |
| Session token stays in `Authorization` or `Sec-WebSocket-Protocol`; receipts stay in RAM only (never URLs, logs, analytics or disk); no personal/device data on wire; strict schemas. | `PROJECT.md` ("yaarian" rules, "Privacy"); `docs/threat-model.md` TB1, TB5; `packages/shared/src/consent.ts:69-75` |
| Cross-device turn-off (`F-T-028-1982`) is an accepted M1 limit (one session per account; no login route). Multi-session login must redesign it. | `D-142 (a)` (answers `D-137`); `tasks/M1-plan.md:146-147` |
| Only the `D-111` mobile test list may change without a new decision; `#94`, `#95`, and `#106` are closed with branches kept (`D-266 (a)`, `D-269`). Unscreened app work may start once this document passes review (`D-239 Q2 (a)`); showing the switch needs a separate yes. | `D-111`, `D-126`, `D-136`, `D-143`, `D-239`, `D-266`, `D-269`, `D-270` |
| `@yaarian/shared` is orchestrator-locked; no new npm packages without supply-chain review; PRs target `<= ~400` changed lines (with tests) and `<= 1` critical area. | `PROJECT.md` ("Reviews", "Dependencies", "Interface lock"); `docs/review-protocol.md` §1 |

## 2. The real starting point on `main` (`0ee72694`)

**Backend:**
- **Shared contracts (`packages/shared/src/`):** `consent-ordered.ts:24-102` exports `CONSENT_WRITER_HEADER` (`"consent-writer"`, line `39`),
  `OrderedConsentUpdate` (`42-52`), `OrderedConsentOffer` (`59-71`), `OrderedConsentReply` (`77-81`), `OrderedConsentConflict` (`83-102`;
  reasons `duplicate | sequence | unseen | era | warmup`), and `orderedConsentFixtures` (`120-135`). `signaling.ts:109-120` exports
  `SIGNALING_PROTOCOL_VERSION_V3 = 3` and `ServerEventV3` (`yaarian.v3`). `common.ts:18-19` bounds opaque ID random bodies to `22..64` chars.
- **Activation & slots (`services/backend/src/`):** `config.ts:41` sets `DB_VIEWER_SLOTS = 2` per account; `admission.ts:11-62,74-92` holds a
  viewer slot until the handler settles (the full `2 s` hold on v3, even if the client aborts). `config.ts:67,97` defaults
  `CONSENT_V3_ENABLED` to `false` and rejects `"true"` outside `development`/`test` (`D-182`). When enabled, `app.ts:151,157` wires
  `orderedDelivery(services)` into `registerEvents` (`delivery.ts:63-69,356-373`, requiring `[protocol, sessionToken]`) and mounts
  `registerConsentV3`. Legacy routes are always mounted (`app.ts:156`).
- **W5 `2 s` release (`auth/deadline.ts`, `consent/v3.ts`, `delivery.ts`):** `markIngress` stamps `REQUEST_BUDGET_MS = 2_000` before body read
  (`deadline.ts:6,25-29`). `v3.ts:41,49-60,212-259` caps transactions at `statementCapMs: 1_500`, `lockCapMs: 1_000` (`503 internal` on budget
  expiry; a cut-off `COMMIT` has unknown outcome per `backend/README.md:151`), and holds `GET`, `PUT`, `POST /confirm`, and pre-handler errors
  (`onSend`, `v3.ts:218-222`) until `t + 2,000 ms`—except when the client's own upload exceeds `2 s` (`D-195`, `F-T-030-1242`;
  `backend/README.md:155`). `changeWithin` (`delivery.ts:328-335`, `v3.ts:243-244`) queues the writer's v3 echo after `COMMIT` and release.
- **Write ordering (`consent/ordering.ts:88-128`, `v3.ts`, `off.ts:32-34`):** Every v3 route fences `consent_era` `FOR SHARE`
  (`era.ts:132-137`), takes shared `A`/`P` keys (plus shared `C` and live calls `FOR KEY SHARE` on `OFF`), and locks only the viewer's
  `consent_owners` and `consent_writers` rows `FOR UPDATE`—never the friend's rows. `decideOrderedConsent` checks `era` (`93`), `consent_ops`
  `duplicate` (`94-95`), and `writeSeq <= high` `sequence` (`96`) before mutating; commits `high` and `op` (`98-103`); on `ON` rejects
  `base > ownVersion` or another writer's `last_off > base` (`unseen`, `106-109`) and `!warmedUp` (`warmup`, `110`); never checks `base` or
  `warmedUp` on `OFF`; increments `own_version` even on no-op, bumps `write_stamp` on real change (`116-120`), and sets `last_off` on `OFF`
  (`121-124`). M1 has no login route: `POST /v1/accounts` is the only `INSERT INTO sessions`, with 30-day expiry (`auth/routes.ts:38-58`, line `46`).
- **Receipts, watermark, rises, restore (`receipts.ts`, `v3.ts`, `notice.ts`, `era.ts`, `limits.ts`):** `receipts.ts:6-43` seals 256-byte
  padded AES-GCM records (`CONSENT_RECEIPT_TTL_SECONDS = 60`, `consent.ts:69`) under an HKDF per-era key (`arrivedAt` on REST/echo; dispatch
  time in `orderedDelivery.mint`, `v3.ts:158-173`). `POST /v3/.../confirm` rate-limits at `60/min` per account (`limits.ts:6`, `v3.ts:255`),
  rejects invalid/wrong-era/superseded receipts with `409 conflict` (`199,203`), rejects `expiresAt <= arrivedAt + 2_000` with
  `410 receipt_expired` (`202`), advances `confirmed_revision` only when the 3-bit projection changes (`204`), and rotates `generation + 1`
  (`206`). `NoticeQueue` (`notice.ts:170-171,186-207`) emits mutual rises after `COMMIT` and is silent on `OFF`. `enforceEraBarrier` (`era.ts:71-90,114-124`; `D-180`) wipes `consents`,
  `consent_ops`, and `consent_writers`, zeroes `consent_owners` counters, and bumps `generation`.
- **T-029 complete & v3 bugs fixed on `main` (`D-265`):** Every slice of T-029 is merged on `main`: S5b (`#164`), S5c (`#170`), S5d-1 (`#171`,
  `a93c4fe0`), and S5d-2 (`#184`, `e2b7bcb2`); `lockAccounts` and `shareAccountRows` are removed. `#172` (`F-T-030-1901`, `F-T-029-2461`) and
  `#183` (`F-T-030-1941`) are also merged on `main`. **`F-T-030-1981` to `1984` remain open before v3 is enabled outside dev/test (`D-246`,
  `D-265`).**

**Mobile client on `main`:**
- `ConsentToggle` and `ConsentSync` are parked (`apps/mobile/__tests__/parkedModules.test.ts:7`); `SignedInApp.tsx:132` passes `null` consent
  into `startCallHandler` (`calls/callScope.ts:61-70`).
- `api/client.ts:249-288` has v1/v2 consent calls only, with no timeout; `api/errors.ts:17,53-56` parses strict `{ error }`, collapsing v3's
  5-field `409 OrderedConsentConflict` into `ApiError("internal", 409)`.
- `SignedInApp.tsx:73-99` connects only `yaarian.v1` (`events/eventSocket.ts:28-48`), refreshes calls on socket `open`, and does not wire
  `watchForeground` (`calls/refreshTriggers.ts:15-20`).
- `sync/resource.ts` (378 lines): `Resource` has one importer (`viewmodel/consentSync.ts:6`); `defaultSchedule` (`56`) has two more
  (`calls/callScope.ts:6`, `sync/sessionScope.ts:11`). `session/sessionStore.ts:20,117,223-256,332` owns device-only SecureStore
  (`yaarian.cleanup`) with a single `SerialQueue`. `session/authController.ts:159-162` currently starts `store.clear` in parallel with the
  `hooks.ending` drain.

## 3. Client state and the ONE display and write rule

> **Mandatory OFF rule:** A person's "turn calls off" is never lost, and never shown as done before the server has it. A tapped `OFF` is
> persisted to the device journal **before anything else happens** (including while an `ON` is in flight or `C === null`), stays stored until
> a server reply whose `op` matches the stored `pending.op` (`200` or `409 duplicate` matching `era`) settles it, and is resent by the app
> itself starting at app open. The app **never** shows a settled `OFF` while the server may still be `ON`.

**Durable journal per `(accountId, friendshipId)`:** Written through `SessionStore`'s serial queue (`sessionStore.ts:117,223-236`) in
device-only `expo-secure-store` (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`, `sessionStore.ts:20`). Pure reads write nothing; taps start the journal
write **before** dispatching `fetch`. Receipts never touch disk. Keys: `yaarian.consentIndex.<accountId>` (array of IDs) and
`yaarian.consent.<accountId>.<friendshipId>` holding `{ installId, era, writer, nextSeq, knownVersion, pending }`, where `pending` is
`{ op, writeSeq, base, era: number | null, enabled } | null`.
- **Write order (`F-T-028-2127`):** For a new or evicted friendship, write the **index before the entry**, so a crash between writes never
  leaves an `OFF` entry that is neither replayed nor erased at sign-out.
- **Measured JSON sizes:** `152 B` idle (`nextSeq: 1, knownVersion: 0`) and `239 B` pending (`nextSeq: 2, knownVersion: 1, enabled: false`),
  ~`154 B`/`243 B` with 2-digit counters. An index of 50 IDs is `1,501 B` (22-char random IDs), `1,601 B` (24-char), or **`3,601 B` at the
  schema max of 64 chars** (`common.ts:19`), exceeding a 2 KB per-item ceiling.
- **Limits, failures & uninstall (`F-T-028-2127`, `2134`, `2142`):** Cap at 50 **settled** IDs (evict oldest settled only). A 51st friendship when all
  50 entries are unsettled must **never** refuse or drop an `OFF`. Look up entries using the server's friend list IDs **as well as** the index
  at every start (no index sharding required). An unreadable index leaves entries that sign-out cannot enumerate; `SessionStore.clear` must
  still delete all keys known in RAM and report cleanup failure. Sign-out, `401`, and local expiry all go through `SessionStore`
  cleanup (`sessionStore.ts:175-190,223-256`; `authController.ts:184-193`), which deletes known journal keys once `M2b` adds them. **Uninstall
  limit (unverified on a device):** iOS Keychain items are commonly reported to survive app deletion, so the list of friendships the user
  changed may remain on a phone after uninstall unless cleared on first launch.
- **Local-storage disclosure:** Someone who can read device secure storage sees which friendships the user changed, how often
  (`nextSeq`/`knownVersion`), and any unfinished `ON` or `OFF` (`pending`). It contains **no** friend toggle and **no** receipts.

**In-memory state per `(SessionScope, friendshipId)`:** `C` (`{ friendshipId, mine, mutual, warmedUp, revision } | null`),
`confirmedOwnVersion`, `era` (`number | null`), `writer` (`UUIDv4`), `nextSeq` (`>= 1`), `knownVersion` (`>= 0`), `readSeq`, `flyingReads`,
`queuedRefresh`, `doubtAt` (`number | null`), `supersededRun` (`0..3`), `confirmQueue` (1 active `POST /confirm` + `62 s` monotonic receipt
memory; exposes `unresolved`, `foreign`), `activePut` (`{ tuple, attemptId, inFlight, retrying } | null`), `queuedTap` (`{ enabled, base } | null`),
`settledWrite` (`{ mine: boolean | null, at } | null`, kept after `409 duplicate` until a covering confirmed `GET`), `replyRecord`
(`{ mine, receipt, at } | null`), `seenSincePut`, `views` (`>= 0`), `retired`, `finishing`, `closed`, `notice`, `loadError`.

**THE ONE RULE:**
- **Shown (`F-T-028-2122`, `2125`):** `C` updates only on a same-era `POST /confirm` with `revision > C.revision` (or any revision when
  `C === null`). Let `ownPending` hold when `queuedTap`, `activePut`, `settledWrite`, or `replyRecord` is non-null.
  - **Unknown before first confirmed read (`F-T-028-2103`):** While `C === null` and `!ownPending`, `checked` is `null` (indeterminate,
    **never** `false` / `OFF`), `checking` is `true`, `canCall` is `false`, and `WARMUP_LOCKED_TEXT` (`viewmodel/consent.ts:25-26`) is **not**
    shown. Tapping `OFF` while `C === null` is allowed (server accepts `base: 0`); if `era` is also `null`, store the `OFF` with `era: null`
    and send it after the first read (`F-T-028-2133`).
  - Otherwise `checked = queuedTap !== null ? queuedTap.enabled : activePut !== null ? activePut.tuple.enabled : settledWrite !== null ? settledWrite.mine : replyRecord !== null ? replyRecord.mine : C!.mine`
    (so `409 duplicate` on an `ON` holds `checked = null`/unknown rather than falling through `??` to an older `C`, `F-T-028-2125`), and
    `checking = !retired && (C === null || doubtAt !== null || confirmQueue.unresolved > 0 || ownPending)` (**covers** first-attempt
    `activePut`, `queuedTap`, retrying writes, `settledWrite`, `replyRecord`, and storage-failure `OFF`s, `F-T-028-2122`).
  - `"you can both call"` and `canCall` hold **iff** `!retired && C !== null && C.warmedUp && C.mine && C.mutual && !checking && !ownPending`.
- **Sent (at most one `PUT` in flight; client caps concurrent consent requests per account and gives `OFF` priority for `DB_VIEWER_SLOTS`, `F-T-028-2106`):**
  - On `flip(false)` (`OFF`): **start storing `nextSeq` + `pending` on disk immediately at the tap, even while an `ON` is in flight or `C === null` (`F-T-028-2101`, `2133`).**
    Never collapse and never wait for `confirmQueue.foreign`. **Abort any in-flight `ON` and send the `OFF` at once** (one rule inside and
    outside sign-out; the server refuses the older `ON` whichever arrives first via `ordering.ts:96` or `106-109`, `F-T-028-2124`, `2132`).
    Wait for the journal write at most a fixed timeout (~`1 s`, `F-T-028-2126`): if it times out or fails, send immediately in RAM using a
    **fresh `writer`** while **keeping the same `op`** (avoids reusing a sequence number after restart and lets the reply clear the late disk
    copy, `F-T-028-2147`; `ordering.ts:106-109` still fences any late old-`writer` `ON`, `F-T-028-2124`), set `notice` (`"turn-off could not be saved on this device"`), and keep `checking: true` via `activePut`. After **every**
    `await` before `fetch`, re-check `closed`, `retired`, `era`, and whether a **newer tap** arrived (so an `ON` is never sent after `OFF`).
  - On `flip(true)` (`ON`): wait while `confirmQueue.foreign > 0`; collapse iff `replyRecord?.mine === true && doubtAt === null && !activePut &&
    !settledWrite && seenSincePut` holds only `replyRecord.receipt`. If an `OFF` is unsettled (offline or in flight), **keep the `OFF` stored
    until it settles and hold the `ON` in RAM** (`queuedTap`), so a kill always replays the `OFF` (`F-T-028-2133`). If SecureStore write fails
    on `ON`, fail closed with `notice` without sending.

**Every `PUT` reply outcome (`F-T-028-2102`, `2121`, `2123`, `2125`, `2129`):**

*Rule for every clearing row:* a reply clears `pending` from disk **only if the stored `pending.op` equals the `op` of the request it
answers**, checked inside the same storage-queue task (`F-T-028-2121`). A reply for an older `ON` must never erase a newer stored `OFF`.

| Reply | Action on `pending` (disk), state, and display |
|---|---|
| `200 OrderedConsentReply` (`era === currentEra`) | Update `high`, `knownVersion = max(knownVersion, offer.ownVersion)`. Clear `pending` **iff `pending.op === req.op`** (same queue task). If no newer tap exists and receipt is not in `62 s` memory (`F-T-028-1803`), set `replyRecord` and enqueue `"reply"` confirm; keep `checked` at `offer.mine` with `checking: true` until confirmed. |
| `409 duplicate` (`era === currentEra`) | Means **my latest write (`op`) was already decided** (`ordering.ts:94-95` checks `consent_ops` before `sequence`; `op` is recorded at `102-103` before `ON` `unseen`/`warmup` refusals at `105-111`, `F-T-028-2125`). Update `high`/`knownVersion`, clear `pending` **iff `pending.op === req.op`**. If no newer tap exists, set `settledWrite = { mine: req.enabled ? null : false, at: readSeq }` (show `OFF` with `checking: true` for `OFF`; show `null`/unknown with `checking: true` for `ON`, never falling back to older `C`!), and run a covering confirmed `GET`. `settledWrite` clears only on a covering same-era confirmed `GET` (`seq > settledWrite.at`) or next `PUT` dispatch. |
| `409 sequence` | Server already accepted a higher `writeSeq` from this `writer` (`ordering.ts:96`). Only if `pending.op === req.op` (no newer tap supersedes it): rotate `writer` + `op` once at `writeSeq = 1` (keeping frozen `base` on `ON`; `0` on `OFF`), persist, and retry immediately. Second consecutive `sequence` (cannot normally happen since a fresh random `writer` starts at `0`, `F-T-028-2129`): **keep any stored `OFF` on disk**, set `doubtAt` + `notice`, keep `checking: true` (never show settled `OFF`). |
| `409 unseen` (`ON` only) | Server recorded `high`/`op` and refused `ON` (`ordering.ts:106-109`). Clear `pending` **iff `pending.op === req.op`**, retire `activePut` (no auto-rebase), set `doubtAt = readSeq`, run fresh confirmed `GET`. |
| `409 warmup` (`ON` only) | Server recorded `high`/`op` and refused `ON` (`ordering.ts:110`). Clear `pending` **iff `pending.op === req.op`**, retire `activePut`, set `doubtAt`, show `notice`. |
| `409 era` (or `200`/WS event with `era !== currentEra`) | If `era <= currentEra` (`409 era` from a stale old-era `PUT` returning after a read already moved the client on, `F-T-028-2129`): ignore as stale; clear `pending` **iff `pending.op === req.op && pending.era < currentEra`**. If `era > currentEra`, run W4 era reset: clear `C`, counters, receipts, timers; rotate `writer` (`nextSeq = 1`); drop pending/queued `ON`; carry unsettled `OFF` at `{ writer, op: new, writeSeq: 1, base: 0, era }` (**without** waiting for any old-era `PUT` still in flight; `ordering.ts:93` refuses the old era first, `F-T-028-2129`); mark `doubtAt`; read fresh (`F-T-028-2115`). |
| `400` | Unrecoverable refusal. Retire `activePut` (if matching), clear `pending` **iff `pending.op === req.op`**, keep prior `doubtAt` (for an `OFF`, set `doubtAt = readSeq`, run a covering `GET`, and show the server's value with the notice, `F-T-028-2141`), show `notice` (if `OFF`, state turn-off could not be applied; never show settled `OFF`). |
| `401` | Session ended. Call `scope.close()` synchronously with **no** drain (`F-T-028-1804`); report possible undelivered `OFF` to user without naming the friend (`F-T-028-2134`). |
| `404` | **Not proof the friendship is gone** (`F-T-028-2123`): the server sends identical `404 { error: "not_found" }` when `CONSENT_V3_ENABLED` is `false` (unmounted routes, `app.ts:122-125,157`) or the friend's account is inactive (`friends.ts:90`). Set `retired = true` (hidden state cleared by a later `GET 200`, `F-T-028-2147`), drop any pending or held `ON`, and stop showing the switch (`canCall: false`, `F-T-028-1805`), **but keep any pending `OFF` on disk and retry it on the next app start or resync.** Absence from the friend list never deletes an entry with a pending `OFF`. It is deleted only when it settles, on `block.applied` for that friend, or by sign-out or session end. An entry without a pending `OFF` may be evicted. |
| `429`, `503`, other `5xx`, other `4xx` (e.g. `403`, `408`, `413` from a proxy, `F-T-028-2129`), `network` / `10 s` abort, malformed reply or malformed `409` | **Unknown outcome.** Keep `pending` on disk (do not overwrite a newer tap), mark `doubtAt = readSeq`, keep `checking: true`, retry the **identical** tuple (`1..30 s` backoff + wake on reconnect/foreground), even detached. |

**`GET` and `POST /confirm` outcomes:** `GET` with no offer sets no `doubtAt`, sets `loadError` only if `C === null`, and backs off `1..30 s`
when `seq > doubtAt`; `GET` `200` enqueues confirm synchronously (`F-T-028-1822`) and supplies `era` for any `OFF` stored with `era: null`;
`POST /confirm` `409 conflict` / `410 receipt_expired` / loss marks `doubtAt` and recovers via `GET` (`3` immediate repeats then `1..30 s`);
`401` behaves as above; `404` stops showing the switch while keeping any pending `OFF` (`F-T-028-2123`).

**Other lifecycle rules:**
- **App start replay (`F-T-028-2104`, `2127`, `2142`, `2147`):** When `SessionScope` opens (not when chat opens), read `yaarian.consentIndex.<accountId>`
  **and** look up entries directly by the server's friend list IDs at every start, and start a detached `OrderedConsentSync` for every entry
  with a pending `OFF` (and pending `ON` only under §10 Q3(b)). Allow the one `era` read for an `OFF` stored with `era: null` even while
  detached or draining (`F-T-028-2147`). On `installId` mismatch, **do not drop** a readable `OFF`: under `D-142` an `OFF` is always safe to
  send, so send it with a fresh `writer`. Only an unparseable/corrupt entry creates a fresh `writer` (`nextSeq = 1`) and drops stale `pending`.
  **Known limit (`F-T-028-2143`):** when the journal holds a pending `ON` at start under Q3(a), an in-flight `ON` left from before the kill
  can commit after a `GET` + `confirm` shows `OFF` (echo corrects it if the socket is open); mention this when Q3 is sent.
- **Reconnect & foreground:** Every socket `open` (including the first, `F-T-028-1810`) and `AppState` `"active"` calls `scope.resync()`:
  rechecks monotonic deadlines, wakes `PUT` retries (including `404`-parked `OFF`s), marks `doubtAt = max(doubtAt, readSeq)`, and runs `<= 1`
  active + `1` coalesced `GET`.
- **Sign-out drain (`F-T-028-2105`, `2128`, `2145`, `2147`):** Stop confirms, non-`era` reads (allow the one `era` read for an `OFF` stored with
  `era: null`), and non-`OFF` journal writes. At sign-out, write `yaarian.cleanup` and erase the **session** first (so a kill during the `5 s`
  drain never brings a signed-out session back via `authController.ts:93-103`, `F-T-028-2145`); only the **journal** outlives the drain,
  which uses a client with its own copy of the token (`forSession`). In `M5`, `authController.ts:159-162` orders journal erasure **after** the
  drain settles (not in parallel beforehand). At drain start: (1) cancel retry backoff on any unsettled `OFF` and abort any in-flight `ON`
  behind it; (2) **retry each unsettled `OFF` until the `5 s` drain ends** (a `GET` + `confirm` sent just before sign-out hold both server
  slots until `2 s`, `admission.ts:74-92`, so a single attempt can hit `503` with `~3 s` left); (3) with 3 or more unfinished `OFF`s, 2 slots,
  and `2 s` per request, not all can finish in `5 s` — remaining ones are reported as undelivered; (4) erase
  `yaarian.consent.<accountId>.*` then `yaarian.consentIndex.<accountId>` **after** the drain finishes; (5) if any `OFF` did not settle
  (`200`/`409 duplicate`), **tell the user** explicitly **without naming the friend** (`F-T-028-2134`). A kill during the drain counts as
  loss case 1 (no notice survives after restart once the session is erased).
- **Dedup, late replies, clock, re-entrancy:** `ConfirmQueue` deduplicates for `62 s` monotonic (`F-T-028-1802`), promotes a matching WS echo
  keeping `at` (`F-T-028-1806`), and keeps `"reply"` out of recovery discard. `replyRecord` clears on its own confirm, a confirmed `GET` with
  `seq > replyRecord.at`, or next `PUT` dispatch (`F-T-028-1821`). Client never compares `Date.now()` to server time. Transitions update
  `this.snapshot` before one `flush()` loop; re-entrant listener calls mark `dirty = true`, break the loop on `this.snapshot !== published ||
  this.closed`, republish, and call `dispatch()` once.

**Every case where an `OFF` can still be lost (and what the user sees):**
1. **Sign-out** (drain timeout at `5 s`, offline, 3+ unfinished `OFF`s competing for 2 slots at `2 s` each, or failed send before journal
   erasure): user sees a post-sign-out notice (without naming the friend) that a turn-off could not be delivered (M1 has no login route,
   `auth/routes.ts:38-58`, so the friend may still call until the session expires or is blocked).
2. **Session end (`401`) or 30-day session expiry (`auth/routes.ts:46`):** synchronous `scope.close()`, no drain; same notice to the user.
3. **App killed after the tap before the first disk write lands (`F-T-028-2142`):** unavoidable; a slow store widens the window to `~1 s`,
   and a new friendship needs two writes.
4. **SecureStore write failure/timeout followed by app kill/restart before settlement:** user sees `"turn-off could not be saved on this device"`
   and `checking: true` while running. (A late old-`writer` `ON` is still refused by `ordering.ts:106-109`; `F-T-028-2124`.)
5. **Unparseable/corrupt entry on restart, unreadable index with friend missing from list (inactive or beyond 200), or readable index missing
   an entry whose index write failed (e.g. over item limit) (`F-T-028-2142`):** entry cannot be restored; user sees unknown state (`C === null`),
   never a false settled `OFF`.
6. **Unrecoverable `400`:** cannot succeed on retry; user sees an error notice and runs a covering `GET` to show the server's value, never a
   settled `OFF` (`F-T-028-2141`).

## 4. Schedule walk (corrected rule)

| Schedule | Final server value | Shown value | Can an `OFF` be lost / gap |
|---|---|---|---|
| Lost reply, then retry | The tapped value | `OFF` with `checking: true` (`settledWrite` on `409 duplicate`, never older `C`) for `OFF`; unknown (`null`) with `checking: true` for `ON` until covering confirmed `GET` | **No** (assuming app stays alive or restarts online with intact journal). |
| Late reply after a newer tap | The newer tap (`ordering.ts:96` or `106-109` refuses older `ON`; `pending` cleared only if `pending.op === req.op`, `2121`) | The newer tap (with `checking: true` until settled & confirmed) | **No.** |
| Two devices of one account | `OFF` beats an unseen `ON`; late `OFF` also undoes a newer `ON` | Follows after event or resync | **No** (fails closed). Unreachable in M1; accepted in `D-142 (a)`. |
| `OFF` tapped while `ON` is in flight | `OFF` (`OFF` stored at tap; in-flight `ON` aborted, `2132`; `pending` cleared only if `pending.op === req.op`, `2121`) | `OFF` (`checking: true`) at once; never settled before server settles (`2122`) | **No** (even if killed between `ON`'s `200` and `OFF`'s send, app start replays stored `OFF`). |
| Killed with unfinished `OFF`, restarted offline for a day | `ON` while offline; `OFF` once reconnected (sent at app start, no chat open needed) | `OFF` (`checking: true`) when viewed; never settled while offline | **No** across offline gap (unavoidable server lag while unreachable). |
| Era change (REST `200`/`409` or WS `consent.updated` with `era > currentEra`) | `OFF` (reset by `enforceEraBarrier`; carried `OFF` at `writeSeq: 1, base: 0, era` without waiting for old-era `PUT`) | Unknown/`checking` during reset, then settled `OFF` after confirm | **No.** |
| Sign-out during a write | `OFF` if drain finishes within `5 s` online (retries until `5 s`, hung `ON` aborted); else old server value | Signed-out screen + explicit notice (no friend name) if any `OFF` did not settle | **Yes**, if offline, drain exceeds `5 s`, 3+ `OFF`s exceed 2-slot capacity, or request fails; user is told. |
| Listener calls block or destroy | Unchanged by client (block removes friendship/consent server-side) | `canCall: false` at once (`retired`/`closed`) | **No** (block removes consent server-side; close without block keeps stored `OFF` for next start). |
| `OFF` tapped twice quickly | `OFF` (tap 1 `writeSeq = k` and tap 2 `k + 1` never collapse; higher `k + 1` fences `k`) | `OFF` (`checking: true`) until the newest `OFF` settles and confirms | **No.** |
| `OFF` tapped, then `ON` tapped offline or while `OFF` is in flight, then app is killed (`2133`) | `OFF` after restart online (`OFF` stays stored until settled; later `ON` is held in RAM only) | `OFF` (`checking: true` -> settled); user re-taps `ON` if still wanted | **No.** |
| Device's storage write fails or times out (`~1 s`, `2126`) | On `OFF`: `OFF` if app stays alive & request settles (fresh `writer` in RAM; old-`writer` `ON` fenced by `ordering.ts:106-109`, `2124`); `ON` if killed before reply. On `ON`: unchanged (not sent). | On `OFF`: `OFF` (`checking: true`) + `"could not be saved"` notice. On `ON`: previous state + notice. | **Yes** on `OFF`, if killed before reply settles. |
| Server answers `503` (or proxy `403`/`408`/`413`) | Unchanged while error persists (or committed if `COMMIT` cut off); tapped value once identical retry settles | Tapped value with `checking: true` until `200`/`409 duplicate` + covering confirmed `GET` | **No** (stays stored and retries; only lost in the universal cases above). |
| Server answers `404` (rollback with v3 off, or inactive friend, `2123`) | Unchanged (`ON` survives until block, `OFF`, or era barrier); `OFF` applied once v3 or friend account returns | Switch hidden (`canCall: false`), **never** settled `OFF` | **No.** Absence from the friend list never deletes an entry with a pending `OFF`. It is deleted only when it settles, on `block.applied` for that friend, or by sign-out or session end. |

## 5. Options and recommendation

| Option | Summary | Failure modes and costs |
|---|---|---|
| **A. Patch `#95` + `#94` stack to v3** (`Resource` -> `RevisionResource` -> `ConsentSyncV2` + `ConfirmQueue`) | Keep old `D-143` baseline (`#106` §11.5 items 2–3): layer v3 nonces, retries, era resets, and journal onto `RevisionResource`. | **High review-loop risk (`docs/lessons.md` Part C #1).** Four stateful classes split ownership across `await`s (`1821`, `1822`, `1901`–`1908` occurred at their seams). `RevisionResource` has no other caller. `#94` predates `calls/` in `SignedInApp.tsx:73-99,132`. Superseded by `D-239 Q1 (a)`. |
| **B. Flat v3 `OrderedConsentSync` + `ConfirmQueue` + `ConsentJournal` (CHOSEN per `D-239 Q1 (a)`, `D-269`)** | Leave `sync/resource.ts` and v1 `ConsentSync` untouched. One single-owner v3 state machine per friendship + adapted `ConfirmQueue` + SecureStore journal. | Zero inheritance seams, zero async gap between `GET` and `ConfirmQueue`, zero `@yaarian/shared` edits, zero new packages, existing v1 tests untouched. Shares the 2 `DB_VIEWER_SLOTS` per account (`config.ts:41`; `F-T-028-2106`), mitigated by a per-account client request cap with `OFF` priority. Costs ~`152–239 B` per toggled friendship. |
| **C. REST-only v3 sync** (variant: WS `consent.updated` acts as a **hint** triggering `GET` + `POST /confirm`, no `promote` or event-receipt confirm) | Drop live receipt confirmation and `promote`; re-read via `GET` + `POST /confirm` on hint, attach, reconnect, foreground (no idle poll needed). | **~`4 s` minimum latency** (`2 s` `GET` + `2 s` `confirm`) vs ~`2 s` for Option B. (With 30 s polling instead of hints, confirm rate is only `2/min` of the `60/min` cap in `limits.ts:6`, and `generation` rotation never fails `PUT`s—only older receipts; both B and C share the 2 `DB_VIEWER_SLOTS`.) **Strongest argument against C:** it still needs the journal, tap-time `OFF` persistence, retries, conflicts, and era handling—saving only event-confirm/`promote` code while doubling latency and requiring a change to `D-111` (addendum line `337`). |

**Slot budget (`F-T-028-2106`):** Real `Admission` (`admission.ts:11-62,74-92`) holds each v3 slot for the `2 s` release. In Option B, an `OFF`
arriving 50 ms after a `GET` and a `confirm` can be admitted with only ~47 ms of its `2 s` budget left; the 3rd and 4th of four simultaneous
`PUT`s get ~1 ms, making `503` + retry likely (calls and chat share the same 2 slots). Client mitigation: serialize/cap consent requests
per account and dispatch `OFF` ahead of reads, confirms, and `ON` (§10 open question 2).

## 6. Phases, timers and late-result rules

| Phase / timer | Clock start (monotonic) | Total bound | What a late result or expiry does |
|---|---|---|---|
| Journal write wait (`F-T-028-2126`) | `SessionStore` serial queue enqueue | `~1_000 ms` (fixed timeout) | Start write first; after timeout, send `OFF` anyway with a fresh `writer` in RAM and treat as failed write (`notice`, `checking: true`) until the write completes. |
| HTTP request (`GET`, `PUT`, `POST /confirm`) | `fetch` dispatch (`api/client.ts:131`) | `10_000 ms` (headers + body; server releases at `t + 2_000 ms`, except slow client uploads per `D-195`) | `AbortController.abort()` settles attempt as `ApiError("network", 0)`; late reply with old `attemptId` is dropped. Server may still commit (`PUT` keeps `pending` and retries same `op`; `confirm` marks `doubtAt`). |
| Confirm queue (`ConfirmQueue`) | Job becomes `active` | `10_000 ms` via `POST /confirm` `AbortSignal` (1 active per friendship) | Fails active job once, marks `doubtAt = job.arrivedAt`, remembers receipt for `62_000 ms`, pumps next job. |
| Receipt dedup memory | Receipt leaves queue | `62_000 ms` (`60 s` TTL + `2 s` release margin; never count-evicted) | Duplicate within `62 s` dropped (or promoted if `PUT` reply matches pending echo); after `62 s` server returns `410`. |
| Superseded read repeat + backoff | Covering `GET` (`seq > doubtAt`) fails | `3` immediate repeats (`0 ms`) on `confirm` `409`/`410`, then `1_000..30_000 ms` doubling | Cleared **only** by same-era `GET` (`seq > doubtAt`) whose `POST /confirm` succeeds. Late `GET` (`seq <= doubtAt`) may advance `C`, never clears `doubtAt`. Paused detached. |
| Ambiguous `PUT` retry backoff | `PUT` gets `network`, abort, `invalid_response`, `429`, `503`, `5xx`, or proxy `4xx` | `1_000..30_000 ms` doubling (woken on reconnect/foreground; runs detached) | Re-sends identical tuple until `200`, valid `409`, `400`, `401`, era reset, or superseding tap (on `OFF`, kept until settled, `2133`). `404` stops showing switch and keeps `OFF` for next start/resync (`2123`). |
| Sign-out drain (`SessionScope.drain`) | `AuthController.signOut()` (`authController.ts:159-162`) | `5_000 ms` (`SIGN_OUT_DRAIN_MS`) | Write `yaarian.cleanup` and erase session first; drain with token copy (`forSession`), retrying unsettled `OFF`s until `5_000 ms` (`0 ms` on `401`); erase **only the journal** **after** drain settles; notify user (without friend name) if any `OFF` did not settle. |

## 7. Two-run privacy argument

Compare two runs differing only in friend F's private toggle when viewer V is not entitled to see mutual consent: **(I)** `V.mine = false` while
F stays `false` vs toggles `false -> true -> false`; **(II)** `V.mine = true` while F stays `false` vs silently revokes `true -> false`.
1. **Wire inputs:** When `V.mine = false`, `v3.ts:142` projects `mutual: false`, `NoticeQueue` emits nothing (`notice.ts:170-171,194`),
   `ownVersion`/`high` count only V's writes (`ordering.ts:88-124`), `revision` moves only when V's 3-bit projection changes (`v3.ts:204`), and
   receipts are 256-byte random-nonce AES-GCM ciphertexts (`receipts.ts:27-43`). Delayed mutual rises still current mint fresh receipts at
   dispatch (`v3.ts:158-173`, `D-116`, `F-T-028-1501`), with `F-T-030-1901`, `F-T-029-2461` (`#172`), and `F-T-030-1941` (`#183`) fixed on
   `main` (`D-265`).
2. **Timing:** `v3.ts:49-60,202,218-222` releases every `GET`, `PUT`, `POST /confirm`, and error at `t + 2,000 ms` (except V's own slow upload,
   `D-195`), seals REST receipts at `arrivedAt + 60 s`, checks expiry at `arrivedAt + 2 s`, and locks zero friend consent rows. T-029 is complete
   on `main` (`D-265`), removing account-row lock coupling.
3. **Requests, UI, logs, disk:** Write dispatch never reads unconfirmed `mutual`. UI shows `"you can both call"` and `canCall` only when
   confirmed `mine && mutual && warmedUp && !checking && !ownPending`. Zero client logs; receipts stay in RAM; SecureStore stores only V's
   counters, random UUIDv4 nonces (`consent-ordered.ts:18-20`), and V's own `pending` write.

## 8. Per-module disposition of `#94` and `#95` (closed, branches kept, `D-266 (a)`, `D-269`)

| Module / tests in `#95` and `#94` | Disposition | Reason |
|---|---|---|
| `src/sync/confirmQueue.ts` (`#95` `164` lines at `7ee7f88`; `178` at `8a20bf1`) | **KEEP (adapt)** | Sound FIFO confirm queue with `60 s+` receipt memory (`1802`), `promote` (`1806`), `releaseQueued` (`1701`). Add `AbortSignal`, `at`, `hasSettled`, `resetForEra`; keep `"reply"` out of recovery discard. |
| `src/sync/resource.ts` diff (`#95`), `src/sync/revisionResource.ts` (`190` on `#95`; `257` at `8a20bf1`) | **DROP** | Keep `main`'s `resource.ts` (378 lines) untouched for v1 `ConsentSync` until M6. Avoids the split-owner bugs (`1821`, `1822`, `1901`–`1908`). |
| `src/viewmodel/consentSyncV2.ts` (`#94`, 262 lines) | **REWRITE** | Replace with flat v3 `src/viewmodel/orderedConsentSync.ts` + `src/sync/consentJournal.ts`. |
| `src/viewmodel/consentSync.ts`, `src/sync/sessionScope.ts` (`#94`), `src/session/authController.ts` (`main`) | **KEEP (adapt in M5)** | Route protocol `3` -> `OrderedConsentSync`, `1` -> `ConsentSync`; add `resync()`, `accountId`, app-start pending-`OFF` replay. Change `authController.ts:159-162` in **M5** to erase the **journal** **after** the drain settles (`F-T-028-2128`, `2144`, `2145`). |
| `src/SignedInApp.tsx`, `App.tsx` (`#94`) | **REWRITE** | Re-wire on `main`'s `calls/` runtime (`SignedInApp.tsx:73-99,132`) in M5. |
| `confirmQueue.test.ts` (209), `s3-astra-95.test.ts` (36) | **KEEP (adapt)** | Direct `ConfirmQueue` tests (`1801`, `1802`). |
| `test-support/receiptHarness.ts` (193), `consentReceipts.test.ts` (531), `delta.test.ts` (193), `consentFixPass.test.ts` (139), `s3-astra-94.test.ts` (136), `consentV2Wiring.test.ts` (134), `readSettlement.test.ts` (75), `s3-astra-open.test.ts` (49), `s3-r2-astra-95.test.ts` (34), `s3-r2-astra-94.test.ts` (20), `s3-r2-astra-ui.test.ts` (14) | **PORT to v3 (split across stacked PRs)** | Measured line counts at `8a20bf1` total **`1,518` lines** (`F-T-028-2130`); harness moves **before** `M3a` so `M3a`/`M3b` tests can use it. |
| `#94` edits to existing v1 test files | **DROP edits** | Orchestrator decision (§10): existing v1 test files stay untouched; v3 suites go in new `orderedConsent*.test.ts` files. |

## 9. Slice plan (`<= ~400` changed lines with tests per PR; 0 critical areas for M1–M5)

Mobile slices touch `apps/mobile/**` (no `ship/critical_paths.txt` globs; reviewed per `D-126`). Measured baseline line counts come from `#94`
(`8a20bf1`) and `#95` (`7ee7f88`); remaining counts are estimates (`F-T-028-2130`). `M1`–`M4c` keep `ConsentToggle` parked and **add each
new module to `PARKED` (`parkedModules.test.ts:7`)** so no screen can import them under `D-239 Q2 (a)` (`F-T-028-2131`).
1. **M1 (~320 lines, est.): v3 REST & WS transport (`F-T-028-2146`).** New unscreened files `api/orderedConsentApi.ts` (on top of
   `ApiClient.send`) and `events/orderedEventSocket.ts` (do not touch live `client.ts`/`eventSocket.ts`). `/v3/...` paths, `Consent-Writer`,
   `PUT` returns `{ kind: "reply", ... }` or `{ kind: "conflict", ... }` and throws `ApiError` for everything else (malformed `409` as
   `invalid_response`), transport owns the `10 s` `AbortSignal`, `parseServerFrameV3`, `connectEventsV3` (`yaarian.v3`). Add both new files to
   `PARKED`. *Tests:* `orderedConsentContract.test.ts` (round-trip `orderedConsentFixtures`, all five `409` reasons, `10 s` body abort,
   `v: 1|2` rejection, `misc.test.ts` green).
2. **M2a (~387 raw on `#94`; `178 + 209`): `ConfirmQueue`.** Adapted `confirmQueue.ts` (178 at `8a20bf1`, 164 on `#95`) +
   `confirmQueue.test.ts` (209). Add to `PARKED`. *Tests:* `1801`, `1802` (64-offer burst), `1806`, `10 s` abort.
3. **M2b (~296 lines, est.): `ConsentJournal` + additive `SessionStore` helpers + `s3-astra-95` (`F-T-028-2144`).** `sync/consentJournal.ts`
   (index-first writes, `~1 s` write timeout, `installId` mismatch keeps readable `OFF`, friend-list lookup alongside index, `F-T-028-2126`,
   `2127`, `2142`), additive `SessionStore.deleteKeys` / journal cleanup helper that nothing live calls yet (wiring into live sign-out waits
   for `M5`), and `s3-astra-95.test.ts` (36). Add to `PARKED`. *Tests:* `installId` mismatch keeping `OFF`, index-first crash order, 50-settled
   cap + 51st unsettled `OFF`, unreadable index fallback, crash-safe logout preserving a new session (`A5e`), post-sign-out save no-op.
4. **M2c (193 raw at `8a20bf1`): v3 `test-support/receiptHarness.ts`.** Ported test harness placed **before** `M3a` so `M3a`–`M3c` tests can
   import it (`F-T-028-2130`).
5. **M3a (~380 lines, est.): `OrderedConsentSync` reads, confirms, display, re-entrancy.** Unknown `C === null` state (`2103`), `checking`
   formula covering `ownPending` (`2122`), `flush()` re-entrancy, detach/retire/close. Add to `PARKED`. *Tests:* `1801`, `1804`, `1805`, `1807`,
   `1808`, `1811`, `1822`, `1901`, `1909`, `2103`, `2122` (first attempt and queued `OFF`), listener re-entrancy.
6. **M3b (~360 lines, est.): `OrderedConsentSync` writes, retries, conflicts, eras.** Tap-time `OFF` persistence (`2101`), abort in-flight
   `ON` on `OFF` (`2132`), `op`-matched `pending` clearing (`2121`), `409 duplicate` (`2102`, `2125`), `404` keeps `OFF` (`2123`), proxy `4xx`
   (`2129`), `503`/storage failure (`2126`), WS + REST era reset (`2115`, `2129`), `OFF` with `C === null` / `era: null` and `ON` held in RAM
   (`2133`), `consentSyncFor` protocol `3`. *Tests:* `1803`, `1821`, `1902`/`1921`, `1903`–`1905`, `1908`, `1941`–`1943`/`1961`, `2041`–`2043`,
   `2101` (including kill between `ON`'s `200` and `OFF`'s send), `2102`, `2121`, `2123` (both inactive-friend and rollback-beyond-200 traces),
   `2125`, `2132`, `503`.
7. **M3c (~280 lines, est.): Unwired sign-out drain helper & per-account request cap (`F-T-028-2128`, `2130`, `2144`).** Retry unsettled `OFF`s
   until `5 s` drain ends (using `forSession` token copy), per-account request cap with `OFF` priority (`2106`), undelivered-`OFF` notice
   without friend name (`2134`). Live `authController.ts` / `SessionStore` sign-out ordering changes move to **M5** (`D-239 Q2 (a)`). Add new
   files to `PARKED`. *Tests:* `2105`, `2106`, `2128` (`503` retry inside `5 s`, 3+ `OFF`s report remainder).
8. **M3d (~341 raw; `266 + 75`): Ported `consentReceipts` part 1 + `readSettlement.test.ts`.** Core receipt/confirmation/lost-reply schedules.
9. **M3e (~333 raw; `265 + 34 + 14 + 20`): Ported `consentReceipts` part 2 + `r2` Astra probes.** `s3-r2-astra-{95,ui,94}.test.ts` on v3.
10. **M3f (332 raw; `193 + 139`): Ported `delta.test.ts` + `consentFixPass.test.ts`.** Delta and fix-pass schedules on v3.
11. **M3g (319 raw; `136 + 49 + 134`): Ported `s3-astra-94`, `s3-astra-open`, `consentV2Wiring`.** Wiring and open-schedule probes on v3.
12. **M4a (~350 lines, est.): v3 model server (`orderedReceiptServer.ts`, W1–W5) + `S1` tests.**
13. **M4b (~350 lines, est.): Finite schedule explorer + `#106` seeds `a`–`k`.** Serial phase-B drain (50 rounds / 1,000-step guard, `1944`/`1945`/`1962`).
14. **M4c (~300 lines, est.): Paired silent-revoke equivalence (`R12`, `R13`).** Split further if seed groups exceed `400` lines.
15. **M5 (~360 lines, est.): Production `yaarian.v3` wiring, app-start replay, live sign-out order & unparking.** Wire `SessionScope`
    (`consentProtocol: 3`, `resync()`, **app-start index + friend-list replay for pending `OFF`**, `2104`, `2127`, `2142`), live sign-out
    order (`authController.ts:159-162` & `SessionStore` cleanup: erase session first, drain with token copy, erase journal afterwards,
    `F-T-028-2144`, `2145`), post-sign-out undelivered-`OFF` notice, `App.tsx`, `SignedInApp.tsx` (`connectEventsV3`, `watchForeground`,
    `block.applied`, `ConsentToggle`, gated `startCallHandler` at `SignedInApp.tsx:132`), and unpark (`parkedModules.test.ts:7`). *Hard gates before M5:*
    - **(a) MET (`D-265`):** T-029 complete on `main` (S5b `#164`, S5c `#170`, S5d-1 `#171`, S5d-2 `#184`; real-Postgres `2044`/`2081` paired tests green).
    - **(b) MET (`D-265`):** `F-T-030-1901` fixed on `main` (`#172`).
    - **(c) MET (`D-265`):** `F-T-029-2461` fixed on `main` (`#172`); `F-T-030-1941` is also fixed on `main` (`#183`).
    - **(d) NOT MET:** `F-T-030-1981` to `1984` open before v3 is enabled (`D-246`, `D-265`), plus a separate backend CRITICAL PR disabling
      legacy v1/v2 consent routes and enabling `CONSENT_V3_ENABLED` outside dev/test (`config.ts:67,97`; `#106` §11.5 item 4).
    - **(e) NOT MET:** separate human unpark go (`D-143`, `D-053`, `D-117`, `D-239 Q2 (a)`).
    *Tests:* `1810`, foreground resync, `block.applied`, app-start `OFF` replay without opening chat (`2104`), sign-out erase-journal-after-drain order (`2105`, `2145`).
16. **M6 (cleanup, after gate (d) AND its own human decision under `D-111`, `F-T-028-2131`): Remove dead v1 consent code (`F-T-028-2115`).**
    Move `defaultSchedule` (`sync/resource.ts:56`) to a small shared helper; delete unreachable v1 `ConsentSync`, `sync/resource.ts`, and v1
    consent tests **only** after a separate human decision approving their deletion (`D-111` keeps every assertion not on its list).

## 10. Decisions (`D-239` answered) and open design questions

**`D-239` is answered (`D-269`):**
1. **`D-239` Q1 — ANSWERED `(a)`:** Write one new, simpler component for version 3 (`OrderedConsentSync`), reuse the parts of `#95` that held
   up, and close `#94`, `#95`, and `#106` with branches kept (`D-266 (a)`, `D-269`).
2. **`D-239` Q2 — ANSWERED `(a)`:** App work may start once this corrected design passes review, **only on code no screen uses** (new files
   added to `PARKED`). Showing the switch needs a separate yes after gates (d) and (e) (gates (a), (b), and (c) are met, `D-265`).

**Pending human question (follows once this document passes review):**
3. **If the app is closed before a change to the switch reaches the server, what should happen at the next start? (`D-142` already settled the
   cross-device case `D-137`/`F-T-028-1982` for M1.)**
   - **(a) RECOMMENDED:** Send an unfinished turn-off again as soon as the app starts. Do **not** resend an unfinished turn-on: show the server's
     value and ask the user to tap again. This **narrows** the accepted `#106` R14 baseline and `D-130 (3)` (which resend both on an intact
     journal and allowed a lost enable only from another session's revoke).
   - **(b):** Resend both. Nothing has to be tapped again, but calls may be turned on by a tap from days ago.
   - **(c):** Resend neither. Simplest, but a turn-off can be lost and calls stay allowed.
   *(In every option a turn-off can still be lost on sign-out, session end/`401`/expiry, or storage failure; see §3.)*

*Orchestrator note (`F-T-028-2108`, `2131`):* `D-111` keeps every assertion not on its list. `M1`–`M4c` keep existing v1 test files untouched
and put v3 suites in new `orderedConsent*.test.ts` files. `M5` edits `parkedModules.test.ts` under the unpark go; `M6`'s deletion of v1
consent tests requires a **separate human decision** before `M6` runs. V3 follows `#106` R10 (`D-143`) where `D-111` expected an ambiguous
write to end after one confirmed read (`revision-design-addendum-watermark.md:226,331-333`).

**Closed design choices (formerly open questions 1, 2, 3, and 4 — settled by `F-T-028-2124`, `2127`, `2133`):**
- *Old Q1 (tap `OFF` while `C === null`):* **Allow** `OFF` while `C === null` (server accepts `base: 0`); if `era` is `null`, store with
  `era: null` and send after the first read.
- *Old Q2 (`ON` tapped while `OFF` is unsettled, offline or in flight):* **Keep the `OFF` stored until settled** and hold `ON` in RAM
  (`queuedTap`), so a kill always replays `OFF`.
- *Old Q3 (SecureStore fails on `OFF`):* Send immediately in RAM with a **fresh `writer`** (avoids reusing a sequence number after restart;
  `ordering.ts:106-109` still fences any late old-`writer` `ON`).
- *Old Q4 (51st unsettled entry or unreadable/oversized index):* Look up entries directly using the server's friend list IDs instead of
  sharding index keys.

**Remaining open questions for the design seat (not chosen here):**
1. What exact per-account in-flight consent request cap should protect calls/chat from v3's `2 s` slot holds (e.g., 1 active with `OFF` priority)? (`orderedConsentSync.ts`, `sessionScope.ts`)
2. Where and with what exact copy (without naming the friend, `F-T-028-2134`) is an undelivered `OFF` shown after sign-out or `401` (given M1 has no login route)? (`authController.ts`, `sessionScope.ts`, `App.tsx`)

## 11. What could not be verified

- **Not run (docs only):** `npm ci`, Jest/Vitest, `typecheck`, `lint`, `bash scripts/check.sh`, real-Postgres `2 s` W5 / `Admission` + DB tests, and device SecureStore per-item byte limits (2 KB ceiling is assumed, not measured on iOS/Android) or iOS Keychain survival across app uninstall.
- **Not inspected:** exact line-by-line contents of `F-T-030-1981` to `1984` (cited from `D-265`).
- **Not read:** `ship/decisions.md` entries outside `D-111`, `D-130`, `D-137`, `D-142`, `D-143`, `D-184`, `D-195`, `D-239`, `D-243`, `D-246`, `D-265`, `D-266`, `D-269`, `D-270`.
