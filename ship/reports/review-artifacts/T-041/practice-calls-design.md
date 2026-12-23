# Practice Calls Design Note (M3 / M4)

Baseline: worktree head `5c094164` (T-029 S5d-2; `lockAccounts` and `shareAccountRows` removed).
Paths below are under `projects/yaarian/` (`sh/` = `packages/shared/src/`, `be/` = `services/backend/`).
Fixed product rule: `data/plan/execution-plan.md` §2.1 (three 1-on-1 call kinds: `friend`, `practice`, `open`; unknown kind refused; no random/automatic pairing; no chat rights; no ring or token before acceptance).
**Precondition:** `PROJECT.md` and `docs/threat-model.md` (TB2, TB6) currently forbid pairing non-friends; the rule-change PR (`execution-plan.md` §2.1) and S5d-2 must merge before any code slice lands.

---

## 1. Places That Assume a Call Belongs to a Friendship

The research (`architecture-and-incentives.md` Fact 5) named **4** backend places (accept, two token checks, join check).
Auditing `5c094164` finds **1 schema rule, 2 shared-contract modules, and 10 backend code sites** (the 4 named plus 6 more that would crash or misbehave when `friendship_id IS NULL`):

| # | Location (`file:line`) | Current assumption | Required change for `calls.kind` |
|---|---|---|---|
| S1 | `be/migrations/001_core.sql:70,79` | `calls.friendship_id NOT NULL`; `active_call_pair` only checks one pair. | Drop `NOT NULL` on `friendship_id` and `ring_expires_at`; add `kind`, `talk_request_id`, `planned_end_at`, `ended_at`, `end_kind`, CHECK/FKs, and `live_slots` (§2). |
| C1 | `sh/calls.ts:36,51,73,89,242-327` | `Call`/`CallView`/`RingingCall` require `friendshipId`; eligibility helpers check friendship/warm-up/consent only. | Keep all existing friend exports strictly unchanged; add `CallKind`, `TalkRequest*`, `TalkCall`, `TalkCallView`, and unified `callEligibility` (§3). |
| C2 | `sh/notifications.ts:20,27` | `call.missed` and `VoipPushPayload` require `friendshipId`. | Keep friend-only; add ordinary `StandardPushPayload` variant for `talk.request.received`. Non-friend calls never send VoIP push. |
| B1 | `be/src/calls/routes.ts:24-40` | `CallRow.friendship_id` is non-null; `callView()` passes it to strict `Call.parse`. | Make `friendship_id` and `ring_expires_at` nullable; add `kind`, `talk_request_id`, `planned_end_at`; project `friend` to `Call` and `practice`/`open` to `TalkCall`. |
| B2 | `be/src/calls/accept-session.ts:50-54` | `withMarker()` always runs strict friend `CallView.parse`, crashing on `TalkCall`. | Project `CallView` when `row.kind === 'friend'` and `TalkCallView` when `row.kind !== 'friend'` (preserving `acceptedByThisSession`, D-112). |
| B3 | `be/src/calls/routes.ts:51,72-73` | `lockCall()` unconditionally queries `friendships` with `!`. Used by every locked call path. | Type `friendship: FriendRow \| null`; load `friendships` only for `kind === 'friend'`, and `talk_requests` for `kind !== 'friend'`. |
| B4 | `be/src/calls/routes.ts:120-123` | `expired()` sends `call.missed` push using `row.friendship_id`. | Guard on `row.kind === 'friend' && row.friendship_id`; non-friend calls never enter `ringing`. |
| B5 | `be/src/calls/routes.ts:251-297` | `deliverRing()` calls `warmedProjection(call.friendship_id)` and `JOIN friendships` for VoIP push. | Gate through `callEligibility(..., "ring")`; immediately refuse/return for `practice`, `open`, or unknown kind. |
| B6 | `be/src/calls/routes.ts:321-323,425-427` | `readProbeTarget()` and `POST /v1/calls` look up any live call between the pair without checking `kind`. | Filter `AND c.kind = 'friend'` when probing/replacing a friend call; non-friend live calls block creation via `live_slots` (`409 conflict`). |
| B7 | `be/src/calls/routes.ts:508-514` *(research #1)* | `POST /v1/calls/:id/actions` `accept` runs `warmedProjection` + `ringEligibility` on `locked.friendship`. | Route through `callEligibility(..., "accept")`; refuse `accept`/`decline`/`cancel` on non-friend calls (`409`). Only `end` applies to accepted non-friend calls. |
| B8 | `be/src/rooms/mint-precheck.ts:34-43` *(research #2)* | Plain-read precheck loads `friendships` with `!`, runs `warmedProjection` + `roomTokenEligibility`. | Branch on `call.kind` via one-statement facts read + `callEligibility(..., "token")`; unknown kind fails closed (`403`). |
| B9 | `be/src/rooms/routes.ts:53-59` *(research #3)* | Authoritative token mint under `lockCall` calls `warmedProjection(friendship.id)` + `roomTokenEligibility`. | Use one post-wait facts statement + `callEligibility(..., "token")`; verify stored `talk_requests` binding for `practice`/`open`. |
| B10 | `be/src/rooms/join-check.ts:112-123` *(research #4)* | `decideUnderLock()` calls `warmedProjection(friendship.id)` + `roomTokenEligibility`. | Use one post-wait facts statement + `callEligibility(..., "join" \| "rejoin")`; unknown kind or broken binding denies and removes participant. |

Also verified on `5c094164`:
- `be/src/calls/routes.ts:81-84,125-128,237-241` (`readCall`, `callDeadline`, `reconcileAcceptedCalls`): in `callDeadline`, return `0` (immediately due) whenever `kind` is unknown or its deadline column (`ring_expires_at` for `friend`, `planned_end_at` for `practice`/`open`) is `NULL`; mirror this null-safe check in `readCall` and `reconcileAcceptedCalls`.
- `be/src/consent/off.ts:32-34` (`lockLiveCalls`): already filters `WHERE friendship_id = $1`, so consent OFF never locks non-friend calls.
- `be/src/safety/routes.ts:55-64,94-96` (`POST /v1/blocks`, `POST /v1/reports`): already match `calls` by `(caller, callee)` and reference `call_refs(id)`. Block needs `ORDER BY id` on its `calls` query, `end_kind = 'blocked'`, and `talk_requests` cancellation.
- `be/src/calls/terminal.ts:17-34`, `be/src/rooms/media.ts:246-339`, `be/src/rooms/sweep.ts:35`: key only on `calls.id` and `(caller, callee)`, never `friendship_id`.

---

## 2. Tables, Columns, Constraints, and Migration Order

**Explicit SQL rule (fixed):** `live_slots`, call termination, and `ended_at`/`end_kind` are written with explicit SQL inside the existing transactions—**no new triggers on `calls` or `live_slots`**. Keep passive `CHECK`, `UNIQUE`, and `FOREIGN KEY` constraints. The only new trigger is the `talk_requests` immutability guard below. (Existing `013_accept_session_digest.sql` and `022_call_refs.sql` triggers stay untouched.)

### 2.1 `talk_requests`, `call_kind_switches`, and `call_kind_restrictions` (new)
```sql
CREATE TABLE talk_requests (
  id text PRIMARY KEY,                                  -- prefix treq_
  kind text NOT NULL CHECK (kind IN ('practice','open')),
  requester text NOT NULL REFERENCES accounts(id),
  recipient text NOT NULL REFERENCES accounts(id),
  language text,                                        -- required for practice
  prompt_id text NOT NULL,                              -- fixed catalog id, no free text
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','accepted','declined','cancelled','expired')),
  idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  closed_at timestamptz,
  CHECK (requester <> recipient),
  CHECK (expires_at > created_at),
  CHECK ((status = 'pending') = (closed_at IS NULL)),
  CHECK (kind <> 'practice' OR language IS NOT NULL),
  UNIQUE (requester, idempotency_key),
  UNIQUE (id, kind, requester, recipient, status)       -- composite FK target for calls
);
CREATE UNIQUE INDEX pending_talk_request_pair
  ON talk_requests (least(requester, recipient), greatest(requester, recipient))
  WHERE status = 'pending';
CREATE INDEX talk_requests_expiry ON talk_requests (expires_at) WHERE status = 'pending';

CREATE TABLE call_kind_switches (
  kind text PRIMARY KEY CHECK (kind IN ('practice','open')),
  enabled boolean NOT NULL DEFAULT false,               -- starts OFF until Slices 1-6 merge
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE call_kind_restrictions (
  account_id text NOT NULL REFERENCES accounts(id),
  kind text NOT NULL CHECK (kind IN ('practice','open')),
  restricted_until timestamptz,                         -- NULL = indefinite until staff clears
  PRIMARY KEY (account_id, kind)
);
```
- **`talk_requests` `BEFORE UPDATE` trigger (the one new trigger):** reject if `OLD.status <> 'pending'`, if `(NEW.id, NEW.kind, NEW.requester, NEW.recipient, NEW.language, NEW.prompt_id, NEW.idempotency_key, NEW.created_at, NEW.expires_at)` is distinct from `OLD`, or if `NEW.status = 'accepted' AND (NEW.closed_at IS NULL OR NEW.closed_at > OLD.expires_at)`.

### 2.2 `calls` (altered in place; no extensions in v1)
Add columns: `kind text NOT NULL DEFAULT 'friend'`, `talk_request_id text UNIQUE`, `talk_request_expected_status text GENERATED ALWAYS AS (CASE WHEN kind = 'friend' THEN NULL ELSE 'accepted' END) STORED`, `planned_end_at timestamptz`, `ended_at timestamptz`, `end_kind text`. Drop `NOT NULL` on `friendship_id` and `ring_expires_at`. Omit `extension_count` from v1.

Passive constraints making wrong states impossible:
1. `CHECK (kind IN ('friend','practice','open'))`
2. `CHECK ((kind = 'friend') = (friendship_id IS NOT NULL))` and `CHECK ((kind = 'friend') = (talk_request_id IS NULL))` and `CHECK ((kind = 'friend') = (ring_expires_at IS NOT NULL))`
3. `CHECK (kind = 'friend' OR (state IN ('accepted','ended') AND accepted_at IS NOT NULL AND planned_end_at IS NOT NULL))`
4. `CHECK (state = 'ended' OR (ended_at IS NULL AND end_kind IS NULL))`, `CHECK ((ended_at IS NULL) = (end_kind IS NULL))`, `CHECK (end_kind IS NULL OR end_kind IN ('hangup','time_up','blocked','lost','staff','legacy'))`, and `CHECK (kind = 'friend' OR state <> 'ended' OR (ended_at IS NOT NULL AND end_kind IS NOT NULL))` *(allows legacy direct-SQL friend-call tests `consent-off-locks.test.ts:54` and `accept-marker.test.ts:191` to pass unchanged without triggers, while all production end paths explicitly set `ended_at` and `end_kind` for every kind)*.
5. `FOREIGN KEY (talk_request_id, kind, caller, callee, talk_request_expected_status) REFERENCES talk_requests (id, kind, requester, recipient, status)` — Postgres physically blocks mismatched `(kind, caller, callee)` or pointing to an unaccepted request (skipped when `talk_request_id IS NULL`).
6. `UNIQUE (id, kind)` — FK target for `live_slots`. Keep `active_call_pair` (`001_core.sql:79`). Every production `UPDATE calls SET state = ...` guards `WHERE state IN ('ringing','accepted')` (or `state = 'ringing'`), so no terminal call can reopen.

### 2.3 `live_slots` (one live call per person, across all kinds)
```sql
CREATE TABLE live_slots (
  account_id text PRIMARY KEY REFERENCES accounts(id),
  call_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('friend','practice','open')),
  since timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (call_id, kind) REFERENCES calls (id, kind)
);
CREATE INDEX live_slots_by_call ON live_slots (call_id);
```
- **Explicit SQL helpers (no triggers):**
  - `claimLiveSlots(db, callId, kind, caller, callee)`: inserts `(lo, callId, kind)` then `(hi, callId, kind)` in strictly ascending `account_id COLLATE "C"` order with `ON CONFLICT (account_id) DO NOTHING RETURNING account_id`; returns `true` only if both rows insert. Called inside `SAVEPOINT reserve_call` right after `INSERT INTO calls` (on `false`, rolls back to savepoint or rolls back accept).
  - `releaseLiveSlots(db, callId)`: runs `DELETE FROM live_slots WHERE account_id IN (SELECT account_id FROM live_slots WHERE call_id = $1 ORDER BY account_id COLLATE "C" FOR UPDATE)`. Called explicitly right after every `UPDATE calls` that leaves `'ringing'`/`'accepted'` (`finishCall`, `expireCall`, `expireRingingCalls`, `decline`/`cancel`, block, suspension, restriction, kill-switch).

### 2.4 `call_attendance` (new)
```sql
CREATE TABLE call_attendance (
  call_id text NOT NULL REFERENCES call_refs(id),       -- immutable ref: zero lock on calls (022_call_refs.sql)
  account_id text NOT NULL REFERENCES accounts(id),
  room_sid text NOT NULL,
  participant_sid text NOT NULL,
  joined_at timestamptz NOT NULL,
  left_at timestamptz,
  left_source text CHECK (left_source IS NULL OR left_source IN ('event','reconciled','unknown')),
  PRIMARY KEY (call_id, participant_sid),
  CHECK ((left_at IS NULL) = (left_source IS NULL)),
  CHECK (left_at IS NULL OR left_at >= joined_at)
);
CREATE INDEX call_attendance_by_account ON call_attendance (account_id, joined_at);
CREATE INDEX call_attendance_open ON call_attendance (call_id) WHERE left_at IS NULL;
```
- Inserted on **allowed** `participant_joined` in `decideUnderLock` (`be/src/rooms/join-check.ts:132`). `participant_left` sets `left_source = 'event'`; `room_finished` and terminated-call `cleanRoom` close open rows with `left_source = 'reconciled'` (via `call_refs`, never taking `lockCall`).
- **Qualifying attendance rule (fixed):** count `'event'` and `'reconciled'` (where closure confirms >= 5 min overlap after both joined), never `'unknown'`; still report `'reconciled'` separately in the M4 95% audit.

### 2.5 Migration Order for Existing Rows
Filenames must match `/^\d{3}_[a-z_]+\.sql$/` (`be/src/db.ts:115`). Take `ACCESS EXCLUSIVE` on `calls` **first** (avoiding F-T-029-2301 deadlock, `022_call_refs.sql`):
- **Migration 1 (Slice 2):** (1) create `talk_requests` + tightened `BEFORE UPDATE` trigger, `call_kind_switches` (seeded `false`), `call_kind_restrictions`, `call_attendance`; (2) `LOCK TABLE calls IN ACCESS EXCLUSIVE MODE`; (3) add `calls` columns (`kind` default `'friend'`) and drop `NOT NULL` on `friendship_id`, `ring_expires_at`; (4) backfill `UPDATE calls SET ended_at = COALESCE(accepted_at, created_at), end_kind = 'legacy' WHERE state = 'ended' AND ended_at IS NULL`; (5) add CHECK constraints, `UNIQUE (id, kind)`, and composite FK to `talk_requests`.
- **Migration 2 (Slice 3, alongside explicit `live_slots` SQL in `calls/`):** (1) `LOCK TABLE calls IN ACCESS EXCLUSIVE MODE`; (2) deduplicate any account with >1 live call (keep oldest `accepted`, else newest `ringing`; end excess rows with `end_kind = 'legacy'` and queue `room_cleanup`); (3) create `live_slots` and backfill `(caller, id, kind)` + `(callee, id, kind)` for all live calls.
- **Migration 3 (Slice 4, alongside `rooms/join-check.ts` `switch`):** widen `livekit_inbox.kind` and `livekit_inbox_targets` CHECKs for `'participant_left'` and `'room_finished'`.

### 2.6 Rollout and Rollback Safety
Single-instance stop-then-start deploys only (never mix pre-Slice-3 and Slice-6 binaries). Keep `call_kind_switches` OFF until Slices 1–6 merge. Before any rollback past Slice 3, run a drain transaction ending all `calls WHERE kind <> 'friend' AND state = 'accepted'` with `room_cleanup` rows and wait until `room_cleanup` empties. In `callDeadline`, return `0` (immediately due) whenever `kind` is unknown or its deadline column (`ring_expires_at` / `planned_end_at`) is `NULL`.

---

## 3. One Decision Function for All Call Kinds and All 6 Stages

Add `callEligibility(input)` in `sh/calls.ts` (pure, strict Zod-validated, zero defaults).
- **Unknown kind fails closed first:** any `kind` outside `{"friend", "practice", "open"}` immediately returns `{ eligible: false, reason: "unknown_kind" }`.
- **Shared facts on every kind and stage:** `callerActive`, `calleeActive`, `callerDeclaredAdult`, `calleeDeclaredAdult`, `blockedEitherWay`, `featureEnabled`, `eitherRestrictedForKind`.
- **Stage union:** `CallStage = "request" | "accept" | "ring" | "token" | "join" | "rejoin"`. Existing `callRingEligibility` (`sh/calls.ts:297`) and `roomTokenEligibility` (`sh/calls.ts:319`) stay exported unchanged.

| Kind | `request` | `accept` | `ring` | `token` | `join` / `rejoin` |
|---|---|---|---|---|---|
| **`friend`** | **Refused** (`not_supported`) | `areFriends`, `warmedUp`, `mutualConsent`, `calleeReceivesCalls`, `!calleeInQuietHours`, `callState='ringing'`, `!ringExpired`, `actorIsCallee` | Same as `callRingEligibility` (friend ring + VoIP gate) | `requesterIsParticipant`, `areFriends`, `warmedUp`, `mutualConsent`, `callState='accepted'`, `!pastDeadline`, `acceptSessionMatches` (if callee) | Same as `token` (no session check) + `identityBoundToParticipant`, `currentGeneration`, `!pastDeadline` |
| **`practice`** | `bothEmailConfirmed`, `sharedPracticeLanguage`, `!pairExcluded`, `withinLimits`, `fixedPromptValid`, `actorIsCaller` | Same + `requestStatus='pending'`, `!requestExpired`, `actorIsRecipient`, `bindingMatches` (id, kind, caller, callee) | **Refused** (`ring_not_allowed`; never rings, never VoIP push) | `requesterIsParticipant`, `callState='accepted'`, `!pastDeadline`, `requestBindingValid` (`talk_requests.status='accepted'` and id/kind/caller/callee match), `bothEmailConfirmed`, **`acceptSessionMatches` (if callee, D-112)** | Same as `token` (no session check) + `identityBoundToParticipant`, `currentGeneration`, `!pastDeadline`; ended call permanently refuses both |
| **`open`** | `bothEmailConfirmed`, `audienceAllowed`, `!pairExcluded`, `withinLimits`, `fixedPromptValid`, `actorIsCaller`, `callerQualifyingPracticeCalls >= 3`, `recipientAvailableNow` | Same + `requestStatus='pending'`, `!requestExpired`, `actorIsRecipient`, `bindingMatches`, **`callerQualifyingPracticeCalls >= 3`**, **`recipientAvailableNow`** | **Refused** (`ring_not_allowed`; never rings, never VoIP push) | Same as `practice` `token` with `kind='open'` binding (availability window ending mid-call does not cut off an accepted call) | Same as `practice` `join`/`rejoin` with `kind='open'` binding |
| **Any other** | **Refused** (`unknown_kind`) | **Refused** (`unknown_kind`) | **Refused** (`unknown_kind`) | **Refused** (`unknown_kind`) | **Refused** (`unknown_kind`) |

**Caller discipline & live-call enforcement:**
1. **Own-state refusals before any lock or RPC:** inactive self (`401`), unconfirmed email, self-restricted, wrong actor, terminal request/call, or own `live_slots` occupied (for another partner) are rejected in `snapshot()` (`be/src/db.ts:178-186`) before keys or LiveKit RPCs.
2. **One statement after the last wait:** after the last row lock (`talk_requests FU` or `calls FU`), read all facts in one SQL statement and pass them to `callEligibility`.
3. **Mid-call revocation (fixed):** every write setting `eitherRestrictedForKind = true`, flipping `featureEnabled = false`, or suspending an account (via the wired operator CLI/helper in Slice 5; raw-SQL `UPDATE accounts.status` is forbidden) takes `A(x) X` (or `call_kind_switches(kind) FU`), transitions matching live `calls` to `state='ended', end_kind='staff'`, calls `queueRoomCleanup` + `releaseLiveSlots` before COMMIT, and runs `cleanRoom` after COMMIT.
4. **Neutral refusal codes (fixed):** `POST /v1/calls` keeps generic `409 conflict` when a friend is busy with a third party; talk-request routes return neutral `409 not_available` on partner-side refusals while logging the exact `reason`.

---

## 4. Lock Order and Deadlock-Freedom Proof (on S5d-2 `5c094164`)

No new caller of `lockAccounts`, `shareAccountRows`, or `accounts FOR UPDATE` is added anywhere (`be/src/lock-sites.ts:475-498` S5d-2 stays green). A single new helper `lockAccountExclusive(db, ids)` in `be/src/db.ts` takes `pg_advisory_xact_lock(0, seq)` in ascending `lock_seq` order (OQ-6, `db.ts:187-188`), passing all `lock-sites.ts` rules.

### 4.1 Global Lock Hierarchy (strict total order)
`L0a: consent_era / call_kind_switches (disjoint)` < `L0b: livekit_inbox (single event_id FU)` < `L2: A(x) = (0, lock_seq) asc lock_seq` < `L3: P(lo, hi) = (lo, hi)` < `L4: C(lo, -hi)` < `L5: sessions` < `L6: friend_requests / talk_requests (asc id)` < `L7-8: pair_notice / friendships / consent_owners / consents` < `L9: calls (asc id)` < `L9b: room_cleanup / room_provisioning (by call_id)` < `L10: live_slots (asc account_id COLLATE "C")`.
*(Disjoint spaces unchanged: notice key `R(-lo, hi)` takes no A/P/C/calls; `SEND_LOCK` in `rooms/media.ts:194` runs on its own connection outside DB transactions.)*

**Required ordering update in `be/src/calls/routes.ts`:** run `queueRoomCleanup` (L9b) **before** `UPDATE calls` and `releaseLiveSlots` (L10) in all four termination paths: `finishCall` (`:131`), `expireCall` (`:142`), `expireRingingCalls` (`:149`, locking candidates in `ORDER BY id FOR UPDATE SKIP LOCKED`), and `decline`/`cancel` (`:518`). Verified in `be/src/rooms/media.ts:335-339` that `queueRoomCleanup` does not depend on `calls.state`.

### 4.2 Locks per Path
| Path | Locks acquired, in order | Notes |
|---|---|---|
| **Practice/open accept** (`POST /v1/talk-requests/:id/actions`) | `L0a: call_kind_switches(kind) SH` → `L2: A(lo) S, A(hi) S` → `L3: P(lo,hi) S` → `L6: talk_requests(id) FU` → `L9: INSERT calls` (or `SELECT calls FU` on retry) → `L9b` (if retry expires) → `L10: claimLiveSlots(lo, hi)` (or `releaseLiveSlots` if retry expires). | **Never locks other pairs' `talk_requests`.** Other pending requests are closed post-commit in separate transactions with `status = 'cancelled'` (fixed). `prepareRoom` runs after COMMIT. |
| **Call end — live** (`calls/:id/actions end`, `expireCall`) | `L2: A(lo) S, A(hi) S` → `L3: P(lo,hi) S` → `L9: calls(id) FU` → `L9b: room_cleanup` → `L10: releaseLiveSlots(lo, hi)`. | `expireRingingCalls`: `L9: calls (asc id) FU SKIP LOCKED` → `L9b` → `L10`. |
| **Call end — terminal** (`be/src/calls/terminal.ts:23`) | `L9: calls(id) FU` only. | Verified: no keys, no writes, no `live_slots`. |
| **Block** (`POST /v1/blocks`, `be/src/safety/routes.ts:44`) | `L2: A(lo) S, A(hi) S` → `L3: P(lo,hi) X` → `L6: blocks, friend_requests, talk_requests (pair)` → `L7-8: friendships, consents` → `L9: calls (pair, asc id) FU` → `L9b: room_cleanup` → `L10: releaseLiveSlots(lo, hi)`. | Serializes with accept/ring/mint/join at L3 (`P X` vs `P S`). |
| **Suspension / restriction** (`be/src/safety/enforcement.ts`) | `L2: A(x) X` (`lockAccountExclusive`) → non-key `UPDATE accounts` (`NKU`, compatible with FK `KS`) or `call_kind_restrictions` → `L5: DELETE sessions` (suspension) → `L6: cancel pending requests (asc id)` → `L9: live calls (asc id) FU` → `L9b: room_cleanup` → `L10: releaseLiveSlots(lo, hi)`. | `A(x) X` excludes all pair paths for `x` at L2. `cleanRoom` runs after COMMIT. |
| **Feature kill-switch** (`disableCallKind`) | `L0a: call_kind_switches(kind) FU` (sets `enabled = false`) → `L6: cancel pending talk_requests (asc id)` → `L9: live calls of kind (asc id) FU` → `L9b: room_cleanup` → `L10: releaseLiveSlots(lo, hi)`. | `L0a FU` vs `SH` guarantees no concurrent accept commits after flip. `cleanRoom` runs after COMMIT. |
| **Room cleanup** (`cleanRoom`, `be/src/rooms/media.ts:247`) | `L9: calls(id) NKU` → `L9b: room_cleanup(id) FU`. | Verified: never takes A/P/C, `talk_requests`, or `live_slots`. Reconciles `call_attendance` via `call_refs` only on terminated calls. |

### 4.3 Pairwise Cycle Analysis
Every path acquires locks in strictly ascending level order and strictly ascending key order within every multi-row level (`A`: asc `lock_seq`; `talk_requests`/`calls`: asc `id`; `live_slots`: asc `account_id COLLATE "C"`):
- **Accept vs Accept / Friend-call POST (shared person `B`, pairs `(A,B)` & `(B,C)`):** `L0a SH` and `A(B) S` are compatible; `P` keys and `calls` rows are disjoint; both run `claimLiveSlots` at L10 in ascending `account_id COLLATE "C"` order (DAG even across a 3-party ring `(A,B), (B,C), (C,A)`). Neither acquires any lock after L10.
- **Accept vs Block:** same pair serializes at L3 (`P S` vs `P X`); different pairs sharing `B` overlap only at L10 `live_slots(B)` in ascending `account_id` order.
- **Accept / End / Block vs Suspension / Restriction:** pair paths start at L2 (`A S` asc `lock_seq`); suspension/restriction takes L2 (`A X`) first. Terminal end (L9) and `cleanRoom` (L9 → L9b) take no L2 key and match L9 → L9b.
- **Any path vs Kill-switch (`disableCallKind`):** accept serializes at L0a (`SH` vs `FU`); block/suspension/end/`cleanRoom` share strict `L6 < L9 < L9b < L10` order.
- **Any path vs `consent/off.ts` (`lockLiveCalls`):** verified `consent/off.ts:33` filters `WHERE friendship_id = $1` at L9 `KS` and never touches L6 `talk_requests` or L10 `live_slots`.
- **Result:** wait-for graph is strictly acyclic across every pair and N-party ring.

---

## 5. Contending Attempts and Idempotent Retries

### 5.1 Settling Two Attempts Sharing One Free Person
When two eligible attempts share free person `B` (any roles, same or mixed kinds):
1. Both take `L0a`/`L2`/`L3`, verify `callEligibility` in one post-wait statement, open `SAVEPOINT reserve_call`, `INSERT INTO calls`, and call `claimLiveSlots` (ascending `account_id COLLATE "C"`).
2. Postgres serializes both on `B`'s `live_slots(account_id)` PK index:
   - **Winner** inserts both rows, commits `calls` + `live_slots` (and `talk_requests.status = 'accepted'`), and only **after COMMIT** triggers `deliverRing` (friend) or `prepareRoom` (practice/open) plus the post-commit pass cancelling the participants' other pending talk requests (`status = 'cancelled'`).
   - **Loser** gets `0` rows back for `B` (`ON CONFLICT DO NOTHING`), rolls back to `SAVEPOINT reserve_call` (for `POST /v1/calls`, returning `409 conflict`) or rolls back the accept transaction (leaving the losing `talk_request` `'pending'`, returning `409 not_available`). No `calls` row commits, so the loser can never ring or get room credentials.
   - If the winner rolls back (its other partner was busy), Postgres unblocks the loser and it wins cleanly.
3. When the winning call ends, explicit `releaseLiveSlots` deletes both rows at COMMIT, so the next attempt succeeds immediately.

### 5.2 Retries Returning the Same Call
- **Request creation (`POST /v1/talk-requests`):** client sends `idempotencyKey`; `UNIQUE (requester, idempotency_key)` returns the existing `TalkRequest` if `(kind, recipient, language, prompt_id)` match, or `409 conflict` if payload differs.
- **Request accept (`POST /v1/talk-requests/:id/actions` `{ action: "accept" }`):**
  - Require `accept_session_digest` on `practice`/`open` (D-112, fixed).
  - Enforce `me === talk_request.recipient` (`404 not_found`) in plain-read precheck AND under lock **before** the `status === 'accepted'` retry branch (so the caller can never pass accept-retry).
  - Under `L0a SH -> A S -> P S -> talk_requests(id) FU`, if `status === 'accepted'`, lock the unique bound call (`SELECT * FROM calls WHERE talk_request_id = $1 FOR UPDATE`) and run `expireCall` first (freeing `live_slots` if overdue). Then, only if `call.state === 'accepted'`, `isAcceptingSession` matches, and `callEligibility(..., "token")` passes, return that same call (and run `prepareRoom` after COMMIT if `!call.room_ready_at`). Any other session or ended call gets `409 conflict`.

---

## 6. What Stays Unchanged for Friend Calls (and Proof Tests)

**Unchanged for `kind = 'friend'`:** strict wire shapes/exports (`Call`, `CallView`, `RingingCall`, `CallRequest`, `CallAction`, `VoipPushPayload`, `callRingEligibility`, `roomTokenEligibility`), consent ladder, warm-up, quiet hours, VoIP ringing, `CALL_RING_TIMEOUT_SECONDS`, D-112 accept-session binding, T-029 lock isolation (`S5d-2`, `cleanRoom` NKU, `consent/off.ts` KS, media RPCs before locks), and zero chat/friendship coupling from non-friend calls.

**Existing tests that must keep passing unchanged in every slice:**
- **Contracts:** `sh/contracts.test.ts`, `sh/calls.view.test.ts`.
- **Friend lifecycle & D-112:** `be/src/backend.test.ts`, `be/src/accept-marker.test.ts`.
- **T-029 locks & privacy:** `be/src/calls-keyed-create.test.ts`, `be/src/calls-keyed-lockcall.test.ts`, `be/src/calls-s3a-round1.test.ts`, `be/src/calls-s3b-1642.test.ts`, `be/src/pair-lock-deadlock.test.ts`, `be/src/consent-off-locks.test.ts`.
- **Token, join check & room generation:** `be/src/rooms-s4.test.ts`, `be/src/rooms-s4-refusal.test.ts`, `be/src/rooms-s4-recheck.test.ts`, `be/src/rooms-s4-deadline.test.ts`, `be/src/join-check.test.ts`, `be/src/stale-room.test.ts`, `be/src/room-generation.test.ts`.
- **Static & migration guards:** `be/src/lock-sites.pstatic-s5d2.test.ts`, `be/src/call-refs-migration.test.ts`, `be/src/call-refs-reports.test.ts`.

---

## 7. Slice Plan (<= ~400 Changed Lines, One Critical Area Each)

*Pre-work (M0):* merge T-029 S5d-2 and the `PROJECT.md` / `docs/threat-model.md` rule PR. Every slice is safe to merge alone while `call_kind_switches` stays `false`, and keeps all tests in §6 green unchanged. Enforcement (ending live calls on suspension, restriction, and switch-off) lands in Slice 5 **before** Slice 6 creates the first real practice call, and Slice 6 verifies all three end-to-end on real practice calls before the switch may be enabled.

| Order | PR slice | Critical area | Est. lines | Red-first test (must fail before slice) |
|---|---|---|---|---|
| 1 | **Shared call-kind contracts & `callEligibility`** | `packages/shared/**` (orchestrator) | ~300 | Unit matrix: `callEligibility` refuses unknown kinds, refuses `ring` on `practice`/`open`, refuses `request` on `friend`, enforces D-112 session match, rejects mismatched bindings, matches friend functions 100%. |
| 2 | **Base schema (`talk_requests`, `calls.kind`, `call_attendance`, switches/restrictions)** | Migrations only (no critical `src/`) | ~260 | Concurrent migration + live-call test (no `40P01`) + constraint tests rejecting mutated pending `talk_requests` (H-3), mismatched `(kind, caller, callee, talk_request_id)`, and non-friend `ringing` rows. |
| 3 | **`calls/` kind-awareness + `live_slots` migration & explicit SQL** | `be/src/calls/**` (+ `02Y_live_slots.sql`) | ~380 | Two concurrent `POST /v1/calls` sharing one free person (all roles): fails before slice (both win), passes after (one 201, one 409; fresh call succeeds after end); plus `withMarker` on `TalkCall`, null-safe `callDeadline` (`0`), and `deliverRing`/`calls accept` refusing `practice`. |
| 4 | **`rooms/` kind-aware mint, join-check & attendance** | `be/src/rooms/**` (+ `livekit_inbox` migration) | ~350 | Token mint + `participant_joined` on seeded `practice` call (`friendship_id IS NULL`): crashes on `friendship.id` before slice, passes after; `participant_left`/`room_finished` update `call_attendance` without `lockCall`; unknown inbox/call kind fails closed. |
| 5 | **`safety/` block + wired suspension, restriction & kill-switch call-ending** | `be/src/safety/**` (+ `db.ts` `lockAccountExclusive`) | ~330 | Block cancels pending `talk_request` and ends live `practice` call; suspension (`A(x) X`), restriction (`A(x) X`), and `disableCallKind` (`L0a FU`) each end live calls, free `live_slots`, queue/run `cleanRoom`, and show zero deadlock against concurrent call/block. |
| 6 | **`talk/` routes + live enforcement integration (first real practice call)** | New `be/src/talk/**` + `app.ts` wiring | ~380 | Full M3 contention test across `friend`+`practice` and `practice`+`practice` sharing one free account (all roles); recipient-only same-session accept retry returns same call (caller/2nd-session/post-end -> 404/409); post-commit `'cancelled'` pass closes other pending requests; live practice call ends on suspension, restriction, and switch-off. |

---

## 8. Decisions Only the User Can Make

Reply with numbers and letters (for example, `1a, 2a`). Open-to-talk's 3-call gate also depends on `execution-plan.md` Q8 (already queued).

1. **May two existing friends start a practice or open-to-talk call with each other?**
   - **(a) Recommended:** Yes — allowed under the practice/open rule (still requires explicit per-call acceptance and never skips friend warm-up or friend-call consent). Useful when people meet in practice, become friends, and keep practising together.
   - **(b)** No — once two people are friends, they may only call each other as friends.
2. **Do we want call duration extensions in a later version?** *(v1 ships without extensions: fixed 30 min practice, 20 min open.)*
   - **(a) Recommended:** Plan for one mutual opt-in extension later (+15 min for practice, +10 min for open, requiring both people to confirm before the call ends).
   - **(b)** Keep fixed 30 min / 20 min limits permanently with no extensions.

---

## 9. Not Verified

- **Mobile app (`projects/yaarian/apps/mobile/**`):** not read; mobile parsing of `TalkCall`, `TalkCallView`, and `TalkRequest` events was not audited.
- **Live Postgres / test execution:** no tests, migrations, or concurrent SQL lock schedules were run (design-only).
- **LiveKit Cloud webhook ordering:** whether LiveKit Cloud can deliver `participant_left` before `participant_joined` or omit `room_finished` on `DeleteRoom` was not tested live.
- **Unfriend route (`DELETE /v1/friendships/:id`):** referenced in `sh/friends.ts:110` comments, not implemented in `be/src/friends.ts` at `5c094164`.

---

## 10. Audit Disposition (`data/practice-calls-carbon.md`)

| Finding | Where fixed |
|---|---|
| **H-1** (Rollback/rolling deploy + null-safe `callDeadline`) | §1 (verified notes), §2.6 (stop-then-start, drain before rollback, `callDeadline` returns `0` on unknown/null), §7 Slice 3. |
| **H-2** (Mid-call restriction, kill-switch, wired suspension) | §2.1 (`call_kind_switches`, `call_kind_restrictions`), §3 (caller discipline #3), §4.2–4.3 (lock order), §7 Slices 5–6 (shipped before first practice call). |
| **H-3** (Tighten `talk_requests` `BEFORE UPDATE` trigger; `'cancelled'` status) | §2.1 (all immutable columns + `closed_at <= OLD.expires_at` guard), §4.2 & §5.1 (post-commit `status = 'cancelled'`). |
| **H-4** (Remove Q1b; D-112 session binding; recipient check & `expireCall` on retry) | §3 table, §5.2 (`me === recipient` precheck + locked check, `expireCall` before retry), §8 (Q1 removed). |
| **H-5** (Explicit `live_slots` SQL in Slice 3; `queueRoomCleanup` order; `join-check` `switch`) | §2 (no `calls`/`live_slots` triggers), §2.3 & §2.5, §4.1 (all 4 termination paths + `ORDER BY id`), §7 Slices 2–4 (`switch (row.kind)` + direct `call_attendance` via `call_refs`). |
| **H-6** (No v1 extensions; fix `withMarker` for `TalkCallView`) | §1 (B2: `accept-session.ts:50-54`), §2.2 (`extension_count` omitted), §7 Slice 3, §8 Q2. |
