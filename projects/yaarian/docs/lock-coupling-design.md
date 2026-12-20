# T-029 lock coupling design note (D-143), round 2

Status: this is the one revision after round 1 (T-029.1 Astra and T-029.2 Opus, both FAIL at be0fd6b). Inputs:
F-T-028-2044 (OPEN), F-T-028-2081, F-T-029-101..114 and 121..128, `apps/mobile/docs/client-sync.md` section 11 at
#106 head 1f06999, `services/backend/docs/join-check.md`, D-004, D-136, D-141 and D-143. Line numbers are on main at
75628e9. The join check is on `origin/agent/T-019-1d-iv-b`. The reviewers' scripts in
`ship/reports/review-artifacts/T-029/` (`pr115-astra-replay.sh`, `pr115-astra-chains.sh`, and the schedules in the
test fields of `pr115-opus-findings.json`) are the reference schedules for every ordering in this note.

**Goal.** A friend's writes (consent on or off, a silent revoke, call gates, chat, call settings, reports, and blocks
of or by third parties) never change what the viewer observes: status, error code, body fields, receipt expiry or
timing. The only allowed differences are the authorized projections of the viewer's own pair: mutual consent, warm-up,
friendship, block between V and F, F's account status, and the state of a call between V and F.

**Supersession (D-143, F-T-029-127).** Where this note differs from the #106 W5 lock clauses, this note replaces them.
The replaced clauses are:
- `FOR SHARE` on accounts;
- locking the friendship row;
- "safety and call gates retain exclusive account locks";
- deciding the mutual rise inside the request.

W5's budgets, release at t+2 s, 60 s receipt expiry, per-viewer admission and queues, and W3 writer rows stay. T-030's
v3 routes must follow section 3, and reviewers fail any route that does not.

## 1. Inventory (main, 75628e9)

Modes: FU = `FOR UPDATE`, NKU = `FOR NO KEY UPDATE` (implicit in a plain UPDATE that changes no key column, and the
mode of the row-level part of a DELETE is FU), SH = `FOR SHARE`, KS = `FOR KEY SHARE` (implicit in an FK check on
INSERT and on an UPDATE of an FK column). Every row lock lasts to COMMIT.

Hold times. Main has no default statement cap; T-019 sets 12 s per statement (D-141). A `lock_timeout` (3 s on v2
consent and on socket authorization) bounds each wait, not the transaction (F-T-029-112). The `RPC_TIMEOUT_MS` of 2 s
is a per-RPC budget taken after the locks are acquired.

| # | Site | Locks (explicit, then implicit) | Hold, including RPCs under the lock | Requester |
|---|------|--------------------------------|-------------------------------------|-----------|
| L1 | `db.ts:56-60` `lockAccounts` | account FU, ID order | caller's tx | helper |
| L2 | `friends.ts:67-85` `lockFriendship`, `activeFriendship` | pair FU (L1), then a plain read of the friendship | caller's tx | helper |
| L3 | `chat.ts:18`, `:37` | L2; `warmUp` NKU on the friendship (`consent/routes.ts:57`); INSERT messages: KS on the friendship and the sender account | ms | either friend |
| L4 | `delivery.ts:295-313` socket authorize; callbacks at `chat.ts:45`, `consent/routes.ts:28`, `:177`, `calls/routes.ts:223` | sessions SH (`:298`) **before** L2 or `lockCall` | waits of 3 s each | the recipient's delivery |
| L5 | `consent/routes.ts:69-85` warm-up worker | pair FU, NKU on the friendship; age path only (`:71-77`) | ms; it runs last in the maintenance loop (`app.ts:106-113`) | worker |
| L6 | `consent/routes.ts:101-104`, `confirmation.ts:22` confirm | L2; NKU on the shared friendship row | ms | owner |
| L7 | `consent/routes.ts:118-122` PUT call-settings | own FU, NKU | ms | owner |
| L8 | `consent/routes.ts:139-149` GET consent | L2, plus L3's warm-up write | ms | owner |
| L9 | `consent/routes.ts:152-189` PUT consent | L2; INSERT own consents (KS on the friendship and the account) or DELETE (FU on the row); NKU on the friendship stamp `:172`; mutual rise decided at `:175` | ms | owner |
| L10 | `friends.ts:87-93` `expireRequests` (from GET `:109` and maintenance `app.ts:112`) | NKU on several pending requests, **unordered** | ms | either party, worker |
| L11 | `friends.ts:123-150` create a request | pair FU; expiry UPDATE; INSERT (KS on accounts) | ms | sender |
| L12 | `friends.ts:164-194` respond | pair FU, request FU `:169`; INSERT friendship `:193` | ms | either party |
| L13 | `safety/routes.ts:35-57` block | pair FU; cancel requests (`friends.ts:97`); NKU `removed_at`; DELETE consents; live calls FU (`:47-50`, ringing or accepted only), with `finishCall` and queue cleanup | ms plus call-row waits | blocker |
| L14 | `safety/routes.ts:76-91` report | pair FU; INSERT reports: KS on accounts, the message, **and the call** (`001_core.sql:90-96`) | ms; the call KS waits on call FU | reporter |
| L15 | `calls/routes.ts:49-57` `lockCall` | pair FU, **then** call FU; the waits on the call row happen while the pair is held | caller's tx | helper |
| L16 | `calls/routes.ts:262-300` POST call | L2; live-pair calls FU `:274-277`; **`media.occupied` at `:281` under pair and call locks** (ListParticipants plus a confirming probe, `media.ts:95-96`, `:121-127`, about 4 s); INSERT calls (KS on the friendship and accounts) | about 4 s | caller |
| L17 | `calls/routes.ts:304-376` GET call and actions; `:211-223` ring delivery | L15; UPDATE calls; queue cleanup | ms; accept continues into L18 | either party |
| L18 | `calls/routes.ts:157-199` `prepareRoom`, `sendRoomProvisioning` | L15; probe `:182` under the locks | 2 s per RPC | either party, worker |
| L19 | `rooms/routes.ts:23-100` token | L15; upsert participants `:51` (FK KS); probe `:55` under the locks; **no consent recheck after the probe** (`:67-94`) | 2 s per RPC | either party |
| L20 | `rooms/media.ts:230-262` `cleanRoom` | call FU, cleanup FU; probe and close under the locks | about 10 s (D-141) | post-commit |
| L21 | `calls/routes.ts:115-123` expiry sweep | calls FU SKIP LOCKED in `ring_expires_at` order; queue cleanup | ms | worker |
| L22 | `join-check.ts:156-172` (branch) | inbox FU, pair FU, call FU; `lock_timeout` set to the remaining budget (5 s) | up to 5 s | webhook |
| L23 | `auth/routes.ts:47-56`, `profiles.ts:40`, `media.ts:159-170`, `:199` | new account and session inserts (no peer involved); own NKU; provisioning rows under call FU; the send fence is a session advisory lock on a hashed bigint | ms | various |

## 2. Couplings and their reference orderings

In each ordering, V is the viewer, F the friend, and X and G are third parties. Account IDs sort as written when it
matters.

| ID | Ordering | Reference |
|----|----------|-----------|
| C1 (2081) | V is OFF. F's revoke holds pair FU (main) or SH (W5) on V's row. V's call-settings PUT, chat and consent GET wait | Opus replay, FINDING 2081 |
| C2 (2044) | F revokes (V–F, holds F's row). F's call gate with G queues FU on F's row. V's GET (V–F) queues behind it and hits its `lock_timeout` | Astra T-028 2044 script |
| C3 | Both friends' consent writes update the shared friendship row (`:172`, `confirmation.ts:22`, `:57`) | 2044 family, W3 |
| C4 | After F's revoke commits, the delivery of its echo or hint locks V's row (L4) | Astra 107, 111 |
| C5 | F reports V: pair FU, and also call KS against call FU (L14) | Astra 104 |
| C6 | `cleanRoom` holds the call. F's gate holds the pair (FU, or KS) while it waits. A block or another gate queues behind it | Astra 111, chains `cleanup_*` |
| C7 | F's POST call holds the pair and the call across `occupied` for about 4 s | Opus 126(a), Astra 110 |
| C8 (101) | X<F<V. F's revoke holds KS on F. X's block of F takes FU on X, then waits on F. V's GET on V–X waits on X | Astra chains, replay |
| C9 (124) | F blocks G while G's row is busy. F's row stays FU while it waits, so V's requests to F wait | Opus 124 |
| C10 (121) | A stream of overlapping KS on F's row starves an FU waiter (block, suspension, join check). `lock_timeout` never fires | Opus 121: 4.8-5.0 s versus 0.2-0.3 s |
| C11 (123) | Both friends are OFF and PUT ON at the same moment. Under KS, each reads the other as OFF and nobody emits the mutual rise | Opus 123 |
| C12 (102) | V mints while F withdraws. The withdrawal commits between the consent check at `:33-38` and signing | Astra replay |
| C13 (108) | The ring decision reads callee settings at lock time and consent later. With non-blocking writes these can come from instants that never coexisted | Astra 108 |
| C14 (103) | Without the pair mutex, creating a request races an acceptance, which can leave friends with a pending request | Astra 103 |

## 3. Lock scheme

**Mechanism: fair heavyweight keys, not account row locks (121, 124, 101).** PostgreSQL's lock manager queues a new
request behind any waiter it conflicts with, so a waiting exclusive request is granted after the current holders
finish and cannot be starved. Row locks lack this property (C10). Keys use the two-int4 advisory keyspace, which is
separate from `media.ts`'s hashed bigint fence and from the migration key. A new column
`accounts.lock_seq int GENERATED ALWAYS AS IDENTITY UNIQUE` (positive) gives collision-free keys:
- **Account key** A(x) = `(0, seq(x))`. Taken **shared** by every transaction that acts on x or reads x's status.
  Taken **exclusive** only by account-wide transitions (future suspension, ban, deletion), whose outcome every friend
  of x sees.
- **Pair key** P(x,y) = `(lo, hi)`, with lo < hi being the two seqs. Taken **shared** by every ordinary transaction of
  the pair. Taken **exclusive** only by pair-membership transitions of that pair: block, unfriend, and creating or
  responding to a friend request.
- **Rise key** R(x,y) = `(-lo, hi)`. Taken exclusive only by the post-commit pair job below, never by a request.

A block of G by F therefore takes A(F) and A(G) **shared** and P(F,G) **exclusive**. V's V–F transactions take A(V),
A(F) and P(V,F), all shared, so C8 and C9 disappear: no third-party block can make V wait. Ordinary transactions take
**no** account row locks. They read `accounts` plainly after taking their keys. Own settings and profile writes take
A(own) shared and the implicit own-row NKU. Nobody takes FU on an account row, so FK KS on accounts never waits.

**Global order (deadlock freedom; 109, 126).** Locks are acquired at strictly increasing levels. Within a level they are
acquired in ascending key or ID order. There are no upgrades: each key is taken in its final mode the first time.
1. `livekit_inbox` row (webhook only).
2. Account keys.
3. Pair keys (a request touches one pair).
4. sessions SH. This moves after the keys in L4, so a future ban (A exclusive, then deleting sessions) cannot invert it.
5. Friendship NKU (membership transitions and the pair job only); `friend_requests`.
6. Own consent or W3 writer row FU.
7. Call rows, in ID order.
8. `room_cleanup` and `room_provisioning`.

Two kinds of acquisition do not create wait edges:
- **Sweeps.** `expireRequests` (L10) and the ring expiry sweep (L21) take only `FOR UPDATE SKIP LOCKED`, ordered by
  ID, and never wait. L10 currently waits, so it becomes `SKIP LOCKED`.
- **Implicit FK KS.** These fall on rows nobody FU-locks: accounts, the friendship (whose writers take NKU), messages,
  and `call_refs` (below).

The post-commit pair job runs in its own transaction: R exclusive, then levels 5 to 6. The worker `cleanRoom` starts at
level 7. Any wait therefore points to a higher level, so no cycle can form. The P-deadlock cases in section 4 test the
cycle candidates.

**Request classes.**

| Class | Keys | Rows | Notes |
|-------|------|------|-------|
| Pair request: chat, consent GET, PUT and confirm (v3), report, socket authorize | A(both) S, P S | own writer row FU (consent writes) | no friendship lock; no shared-row writes |
| Own settings and profile | A(own) S | own NKU | |
| Call gate: POST, GET, actions, token, ring, `prepareRoom`, join check | A(both) S, P S | call FU | the decision is a single statement (C13); RPCs before the locks (C7) |
| Membership: block, unfriend, request create and respond | A(both) S, P X | friendship NKU, requests, consents, live calls FU | create first does a plain read and answers 409 to existing friends without taking P X (C14) |
| Account-wide: suspension, ban, delete (future) | A(x) X | status UPDATE, then every pair and live call of x, freshly enumerated, in ID order | OQ-6 |
| Pair job (post-commit) | R X | friendship flags NKU | below |
| `cleanRoom`, sweeps | none | call and cleanup FU; SKIP LOCKED | |

**Report FK (C5, 104).** `reports.call_id` references a new immutable `call_refs(id)` table, written with the call and
never row-locked. This keeps referential integrity and removes the report's KS wait on call FU. Messages already
reference rows that nobody FU-locks.

**Consent withdrawal against token mint and join (C12, 102).** The rules for a consent write:
1. ON never meets a live call (a call exists only while consent is mutual; see rule 2).
2. OFF takes, after its own writer row, FU on the pair's live call (level 7, if one exists). In the same transaction it
   ends that call (`finishCall` and queue cleanup), as block does. Ending on withdrawal follows D-004's "no longer
   eligible" removal (OQ-3).
3. Token mint (L19), `prepareRoom` and the join check do their probe **before** taking their locks, as the join check
   already does (section 2), and recheck the probed generation under the locks.
4. Under call FU they read all eligibility facts, consent included, in **one statement**, then sign or allow, with no
   RPC between that statement and COMMIT.

Because OFF needs the call FU that the mint holds, the withdrawal either commits first, so the mint sees it and answers
403, or commits after the issuance commit and ends the call. A grant issued before the withdrawal is then covered by
D-004's join-time removal. In both cases the coupling stays inside V–F's own call, and the mutual projection changes
for V anyway.

**Coherent decisions (C13, 108).** Every eligibility decision (ring at `:217`, VoIP at `:229`, accept, token, join)
reads its facts in one SQL statement taken after its last lock wait, so they come from a single snapshot. Every effect
(insert, ring, sign) comes after that statement, and nothing is decided from facts read before a wait.

**Call row waits (C6, C7, 110, 111).**
- `occupied` moves out of L16's locks, using the same probe-before-locks and recheck-under-lock pattern.
- Gates do a plain read first. A call that is terminated with cleanup pending is answered directly (the existing 503
  or terminal reply), without waiting on the call row that `cleanRoom` holds.
- Every transaction gets a **budget** of 12 s (D-141). Each acquisition sets `lock_timeout` to the time remaining, as
  the join check already does, so chained waits cannot exceed the cap.
- A pair holder now waits only on its own call row, and at most about 2 s (probes are outside locks; a mint holds the
  call across signing only). A membership transition waits on in-flight pair holders and then on its live calls: about
  4 s worst case, under the cap. Chains across pairs are gone because no exclusive key spans two pairs.

**Mutual rise and warm-up: the pair job (C11, 122, 105, 123).**
- Requests never decide or announce the rise. Their own response is computed from their snapshot.
- After COMMIT, every consent write, chat POST and accepted friend request enqueues the **pair job** on a dedicated
  queue (not the maintenance loop), and a sweep backstops it.
- The job takes R exclusive, which serializes it per pair as W5 requires. It then reads in one statement both consents,
  message counts, age, removal and block.
- On a warm-up edge it persists `warmed_up_at` (covering both the count path and the age path), then emits the warm-up
  `consent.updated` events.
- If consent is mutual and `mutual_announced` is false, it sets the flag and emits the friend hint and the
  `consent.mutual` push to each side whose own write response did not already show mutual. If consent is not mutual, it
  clears the flag silently: revoking emits nothing.
- Events are ordered (warm-up before mutual) and deduplicated by the persisted flags.
- All consumers (ring at `:217`, VoIP at `:231`, the push at `delivery.ts:212`, the authorize at `consent/routes.ts:181`)
  use one projection: `warmed = warmed_up_at IS NOT NULL OR <same snapshot predicate>`, defined in one SQL function, so
  a lagging job never denies a ring.

**Legacy v1/v2 consent routes and the cutover (113, OQ-4 revised).**
- Legacy routes keep pair-exclusive semantics: P **exclusive**, so the legacy mutual rise and the friendship-row
  columns behave exactly as today. They therefore still couple a pair while they are live, which is acceptable because
  the toggle is not mounted until v3 is exclusive (#106 11.5 step 4).
- W3 creates owner rows at friendship creation (`friends.ts:193`) and backfills under the write freeze.
- Between backfill and disabling the legacy routes, every legacy write also writes the W3 row in the same transaction,
  which preserves parity.
- The D-143 gate (consent toggle mounted, Call button on) requires: T-029 S1-S6, T-030 W3 and v3, the legacy routes
  disabled, and T-030 W5 per-viewer pool, admission and delivery isolation (114). This note claims lock independence
  only.

**Why V's result is now independent of F's writes.**
1. F's non-membership transactions take only shared keys and F-owned rows. A membership transition of F with a third
   party takes no key that V's V–F transactions use.
2. Every decision is a single-statement snapshot of the authorized facts, and the shared reason codes already collapse
   by precedence.
3. Rises happen after commit and are serialized off V's path.
4. Timing is left to W5's per-viewer isolation (T-030), with the W5 release for consent endpoints.

## 4. Paired requirements (HTTP against real Postgres; red on main, green after the named slice)

**Harness.**
- Each test drives the app over HTTP: `app.inject`, with `test-db.ts` isolation and the fake `media` with RPC promises
  the test controls. The test parks F's request at a database lock it holds from its own connection: F's existing
  consents or W3 row `FOR UPDATE` (for a revoke or an ON), F's live call row, or a held advisory key.
- It confirms that the park took hold with `pg_blocking_pids(F's backend)`.

**Pass criteria (no timing samples; 107, 125).**
1. V's request completes while F stays parked.
2. Its status, error code and body are equal to the idle twin's. Receipts are compared by their decoded fields except
   the random nonce: value, generation, expiry minus ingress. Date headers are excluded.
3. A positive control parks a conflicting request and shows V does wait, which proves the park is effective.

Every case runs on main first and must fail there, except the liveness and positive cases.

| ID | Ordering | Green in |
|----|----------|----------|
| H-2081a/b/c | V OFF; F's revoke parked at F's consents row; V's chat GET and POST, settings PUT (changed and unchanged), consent GET | S2 |
| H-2044 | V OFF to F; F–G accepted call; F's revoke parked; F's token mint with G parked at the probe; V GET consent | S2+S3 |
| H-101 | X<F<V; F's revoke parked; X blocks F (parked waiting); V GET and chat on V–X | S1+S5 |
| H-124 | F blocks G while G holds P(F,G) shared through a parked G–F transaction; V's chat and consent GET with F | S5 |
| H-121 liveness | park H1 holding P shared; start the block (it waits); start H2 shared and assert H2 waits behind the block; release H1; the block commits before H2 | S5 |
| H-123 | both OFF; both ON PUTs parked at their own rows and released together | S2 |
| H-102 | V and F mutual; V's mint parked after its probe under call FU; F's OFF waits; release: 403 or ended call, never a token after the withdrawal commit; the same for the join check | S2+S4 |
| H-108 | POST call parked after its keys; F commits settings OFF, then consent ON; release: the decision equals one of the two committed states | S3 |
| H-104 | F's call report parked after INSERT; V's GET call and token | S5 |
| H-110 | F's POST call with a previous accepted call and `occupied` parked; V's chat, report and block with F | S3 |
| H-111 | `cleanRoom` parked at close; F's GET call; V's chat; a V–F block completes within the budget | S3 |
| H-103 | create a request and accept it concurrently: one friendship, no pending request left | S1 |
| H-122 | five messages each before 24 h; both ON; POST call: ring and VoIP delivered; the warm-up event precedes the mutual one | S2 |
| H-safe | F's block of V parked holding P(V,F) X; V's chat POST waits, then 404, with no message after the block | S5 |
| P-deadlock | the deterministic cycle candidates: block against pair requests in both ID orders, join against `cleanRoom`, the two expiry sweeps against GET list, authorize against a future ban; plus seeded schedules | S1, extended per slice |
| P-static | every lock clause, advisory call, and UPDATE, DELETE or INSERT on `accounts`, `friendships`, `friend_requests`, `consents`, `calls` or `reports` sits in an allowlisted file:class (128) | S1, then each slice |

The H-2044 and H-2081 rows realize the reviewers' 2044 and 2081 orderings at the HTTP level (106). The raw psql
schedules stay as reference artifacts, not as gates. The existing D-141 tests and the T-019 join tests keep passing.

## 5. Slices (one critical area each, about 400 changed lines including tests)

1. **S1 (non-critical: `db.ts`, `friends.ts`, `chat.ts`, `delivery.ts`, `locks.ts`, migration).**
   - Add `lock_seq`, the `locks.ts` key helpers, the harness, P-static and P-deadlock.
   - Move chat to the pair-request class; move membership (requests) to P X; make `expireRequests` SKIP LOCKED; put the
     sessions SH of authorize after its keys.
   - `lockAccounts` stays for unmigrated callers. The H rows that need later slices land as `it.fails`.
2. **T-030 W3** (consent migration, owner rows, legacy dual-write).
3. **S2 (consent).** v3 routes on the classes (built in T-030 slice 6 against this note), legacy routes on P X, the
   pair job and the single warm-up projection SQL function, and OFF ending the live call.
4. **S3 (calls).** `lockCall` on keys, single-statement decisions, `occupied` before the locks, the gate plain-read
   rule, transaction budgets.
5. **S4 (rooms).** The token probe before the locks, the single-statement recheck, and the join check on keys. This
   follows the T-019 1d stack and rebases on it.
6. **S5 (safety).** Block on P X, `call_refs` for reports, removing the `lockAccounts` helper (114), and the liveness
   test.

**Order:** S1, then W3, then S2, then S3, then S4, then S5. They are strictly sequential, because each slice removes the
FU users that the next one depends on.

**The D-143 gate:** all of these plus T-030's v3 cutover and W5 isolation. The pair-job push targets in S2 touch
`delivery.ts` callbacks; any callback inside a critical file goes with that area's slice.

## 6. Open questions for the orchestrator

1. **OQ-1** Confirm the sequential order above, with W3 before S2. Both reviewers agree.
2. **OQ-2** Out of scope: `cleanRoom`'s RPCs under the call lock stay a T-016 backlog item; the gate plain-read rule
   covers the requests. `occupied` is in S3.
3. **OQ-3 (needs a human decision).** Under rule 2 of the withdrawal design, a consent OFF ends a live V–F call in the
   same transaction. That makes the revoke visible in the call, as the call ending. This matches D-004's removal of a
   participant who is no longer eligible, but it happens sooner. The alternative: only refuse new grants, and remove
   participants at their next join.
4. **OQ-4** The legacy routes keep pair-exclusive semantics until the cutover. This reverses round-1's
   recommendation, per 113 and 123.
5. **OQ-5** No timing in the gate. Timing independence rests on T-030 W5 isolation, which is part of the D-143 gate.
6. **OQ-6** Proposed rule for `PROJECT.md`: account-wide transitions take A exclusive and freshly enumerate every pair
   and live call in ID order. Nobody takes FU on an account row.
7. **OQ-7** No `packages/shared` change. The new tables and columns (`lock_seq`, `call_refs`, `mutual_announced`) are
   backend-only.
