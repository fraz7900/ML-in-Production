# T-029 lock coupling design note (D-143)

Status: proposal for review (fresh Astra and fresh Opus) before any T-029 code. Scope: the Yaarian backend. Inputs:
F-T-028-2044 (OPEN, T-028.49), F-T-028-2081 (pre-existing, T-028.47), `apps/mobile/docs/client-sync.md` section 11
at #106 head 1f06999 (W3, W5, 11.4, 11.5), `services/backend/docs/join-check.md`, D-136, D-141, D-143. Line numbers are
on main at 1c39c2c unless a branch is named.

**Goal.** A friend's writes (consent on or off, a silent revoke, call gates, chat, call settings, reports) never change
what the viewer observes: status, error code, body fields, receipt expiry or timing. The only allowed differences are
the authorized projections: mutual consent, warm-up, friendship, block, suspension and call state.

## 1. Inventory of row-locking transactions (main)

Modes: FU = `FOR UPDATE`, NKU = `FOR NO KEY UPDATE` (taken implicitly by a plain `UPDATE` that changes no key column),
SH = `FOR SHARE`, KS = `FOR KEY SHARE` (taken implicitly by an FK check on insert). "Pair" means both friends' account
rows, in `id COLLATE "C"` order. Hold time runs to COMMIT. Main has no default statement cap. The T-019 stack sets
12 s (D-141); the v2 consent routes and socket authorization set `lock_timeout` 3 s.

| # | Site | Statement and mode | Max hold | Whose request |
|---|------|--------------------|----------|---------------|
| L1 | `src/db.ts:56-60` `lockAccounts` | `SELECT * FROM accounts ... FOR UPDATE` (FU) | caller's tx | shared helper |
| L2 | `src/friends.ts:67-74` `lockFriendship` (via `lockActiveFriendship` :76, `activeFriendship` :83) | pair FU (L1), then plain read of friendship | caller's tx | shared helper |
| L3 | `src/chat.ts:18` GET messages, `:37` POST | pair FU (L2); `warmUp` may UPDATE friendships (NKU); INSERT messages (KS on the friendship and the sender row) | ms | either friend |
| L4 | `src/chat.ts:45`, `src/consent/routes.ts:28`, `:178` delivery `authorize` | pair FU (L2) in a socket-authorization tx (`src/delivery.ts:295-303`: sessions SH, `lock_timeout` 3 s) | ms, plus up to 3 s of lock wait | **the recipient's** delivery, started by the sender's write |
| L5 | `src/consent/routes.ts:57` `warmUp` | `UPDATE friendships SET warmed_up_at` (NKU on the shared row) | caller's tx | whichever friend crosses warm-up first |
| L6 | `src/consent/routes.ts:80` `warmEligibleFriendships` | pair FU, then L5 | ms | worker |
| L7 | `src/consent/routes.ts:101-104` POST v2 confirm | pair FU (L2); `confirmation.ts:22` UPDATE friendships `consent_*_<side>` (NKU on the shared row) | ms (3 s `lock_timeout`) | owner |
| L8 | `src/consent/routes.ts:118-122` PUT `/v1/me/call-settings` | own account FU, UPDATE accounts (NKU) | ms | owner |
| L9 | `src/consent/routes.ts:142-149` GET v1/v2 call-consent | pair FU (L2), L5 | ms (3 s `lock_timeout` on v2) | owner |
| L10 | `src/consent/routes.ts:157-172` PUT v1/v2 call-consent | pair FU (L2), L5, INSERT/DELETE own `consents` row, UPDATE friendships `consent_write_stamp_<side>` (NKU on the shared row) | ms | owner |
| L11 | `src/friends.ts:123` create a friend request; `:167-169` respond | pair FU; request row FU | ms | either party |
| L12 | `src/safety/routes.ts:35-56` POST block | pair FU; UPDATE friendships `removed_at` (NKU); DELETE consents; live calls FU (`:47-50`) | ms, plus waits on call rows (L16, L18) | blocker |
| L13 | `src/safety/routes.ts:76` POST report | pair FU | ms | reporter (a report is private) |
| L14 | `src/calls/routes.ts:49-57` `lockCall` | pair FU, then call FU (`:55`), then plain read of friendship | caller's tx, including **waits on the call row** | shared helper |
| L15 | `calls/routes.ts:268-277` POST `/v1/calls`; `:296` re-lock; `:309` GET call; `:325` actions; `:214` ring delivery and its authorize (`:223`) | L14 or L2, plus the live-pair calls FU | ms; an accept continues into `prepareRoom` (L16) | either party |
| L16 | `calls/routes.ts:176-194` `prepareRoom`, `:169` `sendRoomProvisioning` | L14; `media.probe` (`:182`) **under the pair lock** | up to 2 s (`RPC_TIMEOUT_MS`, `rooms/media.ts:16`) | either party or the reconcile worker |
| L17 | `rooms/routes.ts:29-95` POST token | L14; `media.probe` (`:55`) under the pair lock; UPDATE calls | up to 2 s | either party |
| L18 | `rooms/media.ts:230-262` `cleanRoom` (`lockCleanup` :231-232) | call FU and `room_cleanup` FU; probe (`:247`) and close (`:256`) under the lock | about 10 s (D-141) | post-commit cleanup after end, block or expiry |
| L19 | `calls/routes.ts:115-119` ring expiry sweep | calls FU SKIP LOCKED | ms | worker |
| L20 | `rooms/join-check.ts:159-170` on `origin/agent/T-019-1d-iv-b` | inbox FU, pair FU, call FU; `lock_timeout` = remaining budget (default 5 s) | up to 5 s | LiveKit webhook (join of either party) |

The auth paths take no row locks: `auth/routes.ts:28` is a plain read and `profiles.ts:40` is an own NKU. Main has no
suspension or ban writer yet.

## 2. Cross-account couplings, with concrete orderings

V is the viewer and F the friend. In each ordering the "idle twin" is the same schedule without F's write.

- **C1 = F-T-028-2081 (L10 and L2 against L3 and L8).** V is OFF. At t0, F sends PUT revoke, and L10 takes pair FU on
  V's row. At t0+5 ms, V sends PUT `/v1/me/call-settings`, and L8 waits on V's own row until F commits. The same wait
  hits V's chat GET and POST (L3), consent GET (L9) and any of V's call gates. Idle twin: no wait. Under W5 the same
  ordering holds, because F's SH on V's row conflicts with V's FU or NKU.
- **C2 = F-T-028-2044 (call gate FU queued behind a shared lock).** With W5: at 0, F revokes under SH on the pair for
  550 ms. At 50 ms, a call gate (L14) asks for FU and queues. At 700 ms, V's GET asks for SH and queues behind the FU
  waiter. Its 1 s `lock_timeout` fires: 503, against 200 in the twin. On main the same leak is direct: F's token mint
  (L17) holds pair FU for up to 2 s across the probe, so V's v2 GET waits up to 2 s, and with 3 s `lock_timeout` the
  slower case turns into a timeout.
- **C3 (shared friendship row, L5, L7 and L10).** F's revoke updates `consent_write_stamp_<F>`, which takes NKU on the
  friendship row. V's concurrent PUT updates `consent_write_stamp_<V>` on the same row and waits for F's COMMIT. Confirm
  (L7) and warm-up (L5) behave the same way. Removing the pair FU alone does not close C3.
- **C4 (delivery authorization, L4).** F's revoke commits. Its own-echo `consent.updated` authorize runs
  `activeFriendship(F)`, which takes pair FU on **V's** row after the commit, for up to 3 s of lock wait when contended.
  V's requests in that window wait on it. Mutual-rise friend hints (`:178`) take the lock the same way. Shared
  `authorizations` workers also let F's deliveries delay V's.
- **C5 (private report, L13).** F reports V: pair FU. V's next request waits for F's report tx, which reveals the
  report's timing to its target.
- **C6 (call gate waiting on cleanup while holding the pair).** A call has ended and `cleanRoom` (L18) holds the call
  row for about 10 s. F sends GET `/v1/calls/:id`. `lockCall` takes pair FU at once, then waits on the call row about
  10 s **while holding V's account row**. V's chat, settings and consent requests all wait about 10 s (under the 12 s
  D-141 cap, so they are slow rather than failing). L16, L17 and L20 behave the same way, for up to 2 s or 5 s.
- **C7 (friend requests and the warm-up worker, L11 and L6).** These take pair FU in the same way. They are lower risk,
  but they use the same helper and are fixed with it.

## 3. Proposed lock scheme

**Principle.** A row is *owned* by one account: that account's `accounts` row, its consent and writer rows (W3), and
its call-settings columns. A request may take a lock that conflicts with the friend's non-safety requests only on rows
its own account owns. It may take on a peer-owned row only KS, which conflicts with FU alone. Only **safety
transitions** take FU on account rows: block, and future unfriend, suspension, ban or account deletion. A friend's
safety transition is an authorized projection, because its outcome becomes visible anyway.

**Request classes (all READ COMMITTED). Locks are taken in this order and held to COMMIT.**

| Class | Accounts (level 1, ID order) | Then | Never |
|-------|------------------------------|------|-------|
| Pair read or own write (chat, consent GET, PUT and confirm, friend requests, reports, delivery authorize, warm-up worker) | KS on both rows; NKU instead of KS on the own row **only** if the tx updates it | own consent or writer row FU (W3); request row FU (L11) | FU or SH on any account; any lock on the friendship row; any update of a shared row |
| Own settings (call-settings PUT, profile PUT) | NKU on the own row only | none | locks on a peer row |
| Call gate (POST call, GET call, actions, token, ring, `prepareRoom`, join check) | KS on both rows | the call row FU (level 4), then `room_cleanup` and `room_provisioning` FU (level 5) | FU on an account; an RPC under the pair lock where avoidable (OQ-2) |
| Safety transition (block, future suspend, ban, unfriend) | **FU on both rows, as its first lock** | friendship NKU (`removed_at`), consents, live calls FU | taking a weaker mode first and upgrading |
| Worker: `cleanRoom`, expiry sweep | none | call FU, cleanup FU | account locks |

**Reads that must not lock.** Peer consent rows (`consents`, W3 writer rows), the friendship row (read after the
level-1 locks; its only writers are safety, which holds FU on the pair, and the warm-up worker, whose NKU blocks no
reader), `blocks`, the peer account's status and `receive_calls`/`quiet_hours` (read from the KS-locked tuple), and
message counts.

**Required data moves (W3 overlap).**
1. The per-side columns move off `friendships` (`consent_write_stamp_*`, `consent_confirmed_*`, `consent_generation_*`)
   into an own row per (friendship, account), locked FU only by its owner. This is #106 W3 and T-030's
   "consent migration and W3" slice; T-029 depends on it and does not duplicate it.
2. Warm-up stops being written in request paths. `warmed = warmed_up_at IS NOT NULL OR friendshipWarmedUp(snapshot)`
   computes the same answer from messages and age, with no write. The warm-up worker (L6, now KS on the pair) is the
   only writer of `warmed_up_at`, and it emits the rising-edge `consent.updated` events after COMMIT. A chat POST may
   enqueue a post-commit nudge to the worker. Results do not change, because warm-up is monotonic.

**Why the viewer's result no longer depends on the friend's writes.**
1. *Locks.* F's non-safety transactions hold only KS on V's account row, KS or nothing elsewhere on shared rows, and
   FU or NKU only on F-owned rows. V's transactions request KS, own NKU or own FU. In PostgreSQL, KS conflicts only
   with FU, and NKU conflicts with NKU, SH and FU, so no pair of these modes conflicts across accounts. The queue case
   in C2 (a waiter asking for FU) can come only from a safety transition.
2. *Values.* Every decision is a function of the authorized projection: mutual consent, warm-up, friendship, block,
   status, call state, and the callee's ring-time settings. The reason codes in `@yaarian/shared` already collapse by
   precedence (`not_warmed_up` before `no_mutual_consent`). With V OFF the result is the same whatever F's toggle is.
3. *Timing.* With no cross-account lock wait, V's latency depends only on its own work. The consent endpoints keep the
   W5 fixed release at ingress t+2 s and receipt expiry t+60 s (T-030). Chat and settings need no pad (OQ-5).
4. *Delivery.* Authorize uses the pair-read class (KS). Per-viewer authorization and delivery queues are W5 work
   (T-030); T-029 removes only the lock component of C4.

**Interaction with T-016, T-019 and D-141.** `cleanRoom` (L18) keeps its call-row hold of about 10 s (the D-141 basis).
A call gate waiting on it now holds only KS on the pair, so C6 stays inside the call: only the two parties' gates on
**that call** wait, which is mutual call state, under the 12 s cap. A block that waits on a call row held by `cleanRoom`
holds pair FU for up to about 10 s. That is the one remaining case where V can wait on F, and only for F's block, whose
outcome (404 on the friendship) V sees anyway. The T-019 join check keeps its own budget (`JOIN_CHECK_LOCK_WAIT_MS`
5 s) and section-10 caps. With KS it no longer contends with chat or consent, so lock-timeout check errors become
rarer. Its pre-lock probe rule ("no RPC under the lock") is unchanged. The T-014 accept marker is a column on the call
row, written under call FU, and is unaffected. D-141 still holds: the longest legitimate hold (about 10 s) is under the
12 s cap. T-029 adds no longer hold.

**Deadlock freedom.** One global order:
1. `livekit_inbox` row (webhook only).
2. Accounts, in `id COLLATE "C"` order, each in the mode of its class from the start, with no in-tx upgrade from KS to
   FU.
3. `friend_requests` row.
4. Friendship NKU (safety and the warm-up worker only).
5. Own consent or writer rows.
6. Call rows, in id order.
7. `room_cleanup` and `room_provisioning`.

Implicit FK KS locks (an INSERT of messages, consents or call_participants) fall on account and friendship rows that
the tx already holds at level 2, or on the friendship row, which nobody locks FU. An FK KS lock taken after level 6
therefore never waits. Every tx that inserts a row referencing account X must first take level-2 KS on X. Workers
that start at level 6 (`cleanRoom`) never take a level-2 lock. Waits under these rules always point to a strictly later
level, so there is no cycle.

## 4. Testable paired requirements (real Postgres, `test-db.ts` isolated DB)

**Harness (no production test hooks).** Hold F's real request mid-transaction, after F's lock plan, by having the
test's own connection hold a conflicting lock on a row F writes later. For example, an open `INSERT INTO consents` for
F's key makes F's PUT block on its own row while it holds its level-2 locks. For call gates, use the fake `media` with
a promise the test controls. "Held" is confirmed from `pg_stat_activity` (F's backend shows `wait_event_type = 'Lock'`).
Each case runs twice: the twin with F held, and the twin without F. Pass means:
1. V's request **completes while F is still held** (no lock dependency; deterministic).
2. Equal status and error code.
3. Equal body after normalising generated ids and times, and equal headers.
4. For offers: expiry minus ingress is equal, and the W5 release is equal (once T-030 lands).
5. Elapsed time is at most the twin's plus 100 ms.

| ID | Ordering (V is OFF unless stated) | Required |
|----|-----------------------------------|----------|
| P-2081a | F's PUT revoke held; V GET and POST `/v1/friendships/:id/messages` | identical to twin, V done while F held |
| P-2081b | F's PUT revoke held; V PUT `/v1/me/call-settings` (both changed and unchanged) | same |
| P-2081c | F's v2 confirm held; V GET and PUT call-consent | same |
| P-2044 | F's revoke held (550 ms schedule); then a call gate (F's token mint with the probe held 1.3 s); then V GET call-consent | 200 with identical offer in both twins, under V's 1 s `lock_timeout` |
| P-2044-raw | Astra's psql schedule with the new modes (KS for the revoke and the gate, KS for V) | rows returned in both twins, no lock timeout |
| P-C3 | F's PUT held after its own-row write; V PUT ON and confirm | V done while F held |
| P-C4 | F's own-echo authorize held (the socket is open); V chat POST and settings PUT | V done while F held |
| P-C5 | F's POST report held; V's chat, consent GET and call GET | V done while F held |
| P-C6 | Ended call, `cleanRoom` held at close; F GET `/v1/calls/:id` waiting; V chat and settings | V done while F waits |
| P-safe (positive control) | F's POST block held after pair FU; V POST chat | V **waits**, then 404; no message row after the block |
| P-deadlock | 200 random two-account schedules over all classes, including block and `cleanRoom` | no `40P01`, no stuck backend |
| P-static | the source scan: lock clauses (`FOR UPDATE/SHARE/NO KEY UPDATE/KEY SHARE`) and `UPDATE accounts SET status` only in the lock module and allowlisted sites | an allowlist of file:class |

Existing tests stay as they are. The D-141 acceptance tests (`pr111-opus-cleanroom-lock-wait`, Astra 1541) must still
pass.

## 5. Slice plan (one critical area per PR, about 400 changed lines including tests)

1. **S1, lock module and non-critical callers** (`src/db.ts`, `src/friends.ts`, `src/chat.ts`, `src/delivery.ts`,
   tests; not a critical path).
   - Add `locks.ts` with `lockPairRead` (KS), `lockOwnWrite` (NKU), `lockSafety` (FU), and keep `lockAccounts` as a
     deprecated alias of `lockSafety`.
   - Give `lockFriendship` an explicit mode; switch chat, friend requests and delivery authorize to KS.
   - Add the paired harness, P-static and P-deadlock (initial classes). P-2081a lands as expected-fail
     (`it.fails`); it turns green in S2.
2. **S2, consent** (`src/consent/**`; CRITICAL). It depends on T-030's W3 migration slice.
   - Move consent GET, PUT and confirm, and the call-settings PUT, to KS on the pair and own NKU or FU.
   - Make `warmUp` compute without writing, and give the worker the only write and the rising-edge events.
   - Closes 2081 (P-2081a-c), C3 and C4 for consent, and the consent half of 2044.
   - T-030's v3 routes must use the S1 classes. Review both against section 3.
3. **S3, calls** (`src/calls/**`; CRITICAL).
   - Make `lockCall` and `lockActiveFriendship` callers KS; glare stays resolved by `active_call_pair`.
   - Closes 2044 (P-2044, P-2044-raw) and C6 for calls.
4. **S4, rooms** (`src/rooms/**`; CRITICAL). The token route inherits S3. Move the join check from `lockAccounts` to
   KS, after the T-019 1d stack lands. Adds P-C6 for the token route and the join check.
5. **S5, safety** (`src/safety/**`; CRITICAL). The report uses KS (C5, P-C5). The block calls `lockSafety`
   explicitly. Adds P-safe. Retire the `lockAccounts` alias.

**Order:** S1, then T-030 W3, then S2, then S3, then S4 (after T-019 1d), then S5. S3 and S5 can run in parallel with
S2 once S1 is in.

**Conflicts.** S2 touches the same `consent/routes.ts` hunks as T-030's v3 route slices, so stack them or sequence S2
first. S4 conflicts with the open T-019 1d stack in `rooms/join-check.ts`, so rebase S4 on it rather than editing
that stack. The D-143 gate is met when S1 to S5 are merged and the v3 routes follow section 3.

## 6. Open questions for the orchestrator

1. **OQ-1 Ordering with T-030.** S2 needs T-030's W3 migration first (no shared-row updates). Confirm that order, or
   assign the column move to T-029 S2 instead.
2. **OQ-2 RPCs under the lock.** Should T-029 take on the D-141 backlog item of moving `cleanRoom`'s and `prepareRoom`'s
   LiveKit RPCs out of the call-row lock? Recommend no: that is a separate T-016 task. Section 3 already confines
   their holds to the call.
3. **OQ-3 Residual through a block.** V can still wait behind F's in-flight block for up to about 10 s (section 3),
   and V's own block can wait behind F's in-flight consent tx for milliseconds. Recommend accepting this, because the
   block is an authorized projection. Alternatively, pad the block response to a fixed release.
4. **OQ-4 Legacy v1 and v2 consent routes.** These are disabled before mounting (#106 11.5 step 4). Recommend that S2
   still moves them to KS, since they stay live until the v3 cutover.
5. **OQ-5 Padding for non-consent endpoints.** Recommend no fixed release for chat or settings: section 4 proves there
   is no lock dependency, and pool or CPU contention is W5's per-viewer admission (T-030). Confirm that the 100 ms
   tolerance is acceptable for the gate.
6. **OQ-6 Future suspension and ban writers.** These must use `lockSafety`, because a plain `UPDATE accounts SET status`
   takes only NKU, which would not exclude KS readers. Propose recording this as a `PROJECT.md` rule.
7. **OQ-7 Contract change.** None needed: no `packages/shared` shape or rule function changes. Reason codes are unchanged.
