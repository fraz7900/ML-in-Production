# T-029 lock coupling design note (D-143), round 3 (D-147)

Status: round 3, the limited pass that D-147 allows after round 2 (T-029.3 Astra and T-029.4 Opus, both FAIL at fb66a6e).
Round 1 was T-029.1 and T-029.2 at be0fd6b. Inputs:
F-T-028-2044 (OPEN), F-T-028-2081, F-T-029-101..166, `apps/mobile/docs/client-sync.md` section 11 at
#106 head 1f06999, `services/backend/docs/join-check.md`, D-004, D-136, D-141, D-143 and D-147. Line numbers are on main at
75628e9. The join check is on `origin/agent/T-019-1d-iv-b`. The reviewers' scripts in
`ship/reports/review-artifacts/T-029/` (`pr115-astra-replay.sh`, `pr115-astra-chains.sh`, `pr115-r2-astra-replay.sh`,
`pr115-r2-astra-controls.sh`, and the schedules in the test fields of the Opus findings files) are the reference schedules for every ordering in this note.

**Goal.** A friend's writes (consent on or off, a silent revoke, call gates, chat, call settings, reports, and blocks
of or by third parties) never change what the viewer observes: status, error code, body fields, receipt expiry or
timing. The only allowed differences are the authorized projections of the viewer's own pair: mutual consent, warm-up,
friendship, block between V and F, F's account status, and the state of a call between V and F.

**Supersession (D-143, F-T-029-127).** Where this note differs from the #106 W5 lock clauses, this note replaces them.
The replaced clauses are:
- `FOR SHARE` on accounts;
- locking the friendship row;
- "safety and call gates retain exclusive account locks";
- deciding the mutual rise inside the request;
- (D-147) ending a call when consent is withdrawn: an OFF never ends a call.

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
| L22 | `join-check.ts:156-172` (branch) | inbox FU, pair FU, call FU; `warmUp` (friendship NKU, warm events) under call FU on 1d-v; `lock_timeout` set to the remaining budget (5 s) | up to 5 s | webhook |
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
| C15 (161, 142) | A staged migration leaves block on account FU while migrated writers use keys: a request after a block, accept against block (40P01), chat after unfriend, a call after block | Opus 161, Astra 142 |
| C16 (141) | F's revoke holds P S. A redundant request action queues P X, and V's chat queues behind it | Astra 141 |
| C17 (102 r2, 165) | An OFF finds no live call; a concurrent POST then inserts one and a mint signs after the OFF | Astra r2 replay |
| C18 (150, 147) | A read-only GET call takes call FU, so V's GET queues behind F's GET | Astra 150 |

## 3. Lock scheme

**Mechanism: fair heavyweight keys (121, 124, 101).** PostgreSQL's lock manager queues a new request behind any waiter
it conflicts with. A waiting exclusive request is therefore granted once the current holders finish. Row locks lack
this property (C10).

Keys are **transaction-scoped only**: `pg_advisory_xact_lock` and `pg_advisory_xact_lock_shared`, on the transaction's
own client (149, 164). They are released at COMMIT or ROLLBACK, never by hand. Session-level forms are banned except
`media.ts`'s existing send fence, and P-static enforces both rules. A connection whose COMMIT outcome is uncertain is
destroyed, not returned to the pool. Keys use the two-int4 keyspace (objsubid 2), which is separate from the hashed
bigint fence and the migration key. A new column `accounts.lock_seq int GENERATED ALWAYS AS IDENTITY UNIQUE` makes the
keys collision-free.

| Key | Value | Shared by | Exclusive by |
|-----|-------|-----------|--------------|
| A(x) account | `(0, seq)` | every transaction acting on x or reading x's status | future suspension, ban, deletion (OQ-6) |
| P(x,y) pair | `(lo, hi)` | every ordinary transaction of the pair | membership: block, unfriend, request create and respond, legacy consent routes |
| C(x,y) call | `(lo, -hi)` | consent OFF (D-147) | call creation and replacement (POST `/v1/calls`) |
| R(x,y) notice | `(-lo, hi)` | none | the pair notice job |

**Global order (deadlock freedom).** Locks are taken at strictly increasing levels. Within a level they are taken in
ascending key or ID order, and a key is always taken in its final mode the first time, with no upgrades.
1. `livekit_inbox` row (webhook).
2. A keys.
3. P key.
4. C key.
5. sessions SH.
6. Transitional account-row FU, kept by legacy paths until their slice and in their main order.
7. `friend_requests`, friendship NKU, notice row.
8. Own consent or W3 writer row FU.
9. Call rows, in ID order.
10. `room_cleanup` and `room_provisioning`.

Keys come first. Any later key call must re-acquire a key the transaction already holds. That is granted at once,
because PostgreSQL counts a held lock locally and never queues it, so the T-019 join check, which holds the inbox, keys,
account FU and call FU when it calls `lockCall` (`:80`), cannot invert the order (143).

Some acquisitions are not wait edges:
- `SKIP LOCKED` sweeps (maintenance only).
- Implicit FK KS on rows that nobody takes FU on: accounts after S5, the friendship, messages, `call_refs`.
- No wait on a key after a row lock: transitional account FU (level 6) always comes after the keys, and legacy
  `lockCall` keeps the order account FU, then call FU.

**Membership fence first (161, 142, 141).** S0 makes the pair helper (`lockAccounts` with two ids, which every pair
path on main reaches through `lockFriendship`, `lockCall`, the join check and reports) take A shared and P shared
before its existing account FU. Membership transitions take A shared and P **exclusive**, and no account FU at all. From
S0 on, block, request create and request respond exclude every pair path of that pair, migrated or not: the 161
orderings (request after block, accept against block, chat after unfriend, call after block) serialize on P.

A third-party block never touches A exclusively, so it fences nothing outside its own pair. Membership transitions
first run a plain-read precheck: a terminal request, an existing friendship on create, or an existing block gets the
same reply main gives (409 or 204) without taking P X. They then recheck under P X. A redundant retry therefore never
queues an exclusive waiter (141).

Residual, bounded: a genuine block or accept of V–F can wait for one in-flight V–F transaction. That transaction takes
no RPC and only own-row waits, and the outcome changes V's projection anyway.

**Request classes.**

| Class | Keys | Rows | Rule |
|-------|------|------|------|
| Pair request: chat, consent GET, ON and confirm (v3), report, socket authorize | A S, P S | own writer row FU | no friendship lock, no shared-row write except the warm-up edge |
| Consent OFF (v3 and legacy) | A S, P S (legacy: P X), C S | own writer row FU; the pair's live calls FOR SHARE | never ends a call (D-147) |
| Own settings, profile | A(own) S | own NKU | |
| Call creation and replacement | A S, P S, C X | previous live call FU | `occupied` probe before the locks; decision in one statement |
| Call mutation: actions, token, `prepareRoom`, ring, join allow | A S, P S | call FU | probe before the locks; one-statement decision; no RPC after it |
| Call read: GET call | none | none | plain one-statement projection (150) |
| Terminal call path: repeated end, GET on ended | none | call FU (may wait on `cleanRoom`) | holds no key, so nothing queues behind it (147) |
| Membership | A S, P X | friendship NKU, requests, consents, live calls FU | precheck before P X |
| Notice job | R X | notice row NKU | plain reads of consents |
| `cleanRoom`, sweeps | none | call and cleanup FU, SKIP LOCKED | |

**One serialization point for calls (D-147, 102, 165).** A consent OFF takes C **shared** and `FOR SHARE` on the
pair's live (ringing or accepted) calls. Call creation and replacement take C **exclusive**. Mint, `prepareRoom`,
accept and the join allow take call FU.

So an OFF conflicts with every grant path:
- If a creation holds C X, the OFF commits after the call row exists and locks it.
- If an OFF holds C S, a creation decides after the OFF commits and sees it.
- A mint or join holding call FU makes the OFF wait. The OFF commits either before their one-statement decision (they
  refuse) or after their COMMIT (the grant precedes the withdrawal).
- Two OFFs (V's and F's) are compatible, and so are ON and anything else: ON takes no call lock.

The **call continues** after an OFF: no end and no cleanup. New tokens and joins are refused, and D-004 removes the
participant at their next join. Revoking stays silent, and the OFF reply never depends on cleanup (151). Legacy and v3
OFF behave the same way. The round-2 rules "ON never meets a live call" and "OFF ends the call" are withdrawn: a live
call can exist while consent is off.

**Own-state refusal before locks (141, 2044 class).** A gate that the requester's own committed state already refuses,
or that a single plain-read snapshot already refuses, answers without taking C or call locks. Examples are V's own
consent OFF, a no-op OFF, or a terminal request. A refusal linearizes at its snapshot, so only a grant needs the lock.
With V OFF, V's mint, POST call and join are therefore refused without waiting on any F transaction, and a redundant
OFF takes nothing.

**Coherent decisions (108).** Every grant reads its facts in one statement after its last wait. Effects follow it.

**Budgets (146, 166).** A transaction class has a lock budget: 10 s by default, 2 s for W5 consent, and the
join-check budget for joins. Before each statement the helper sets `lock_timeout` to the remaining time and
`statement_timeout` to the remaining time plus 2 s of slack, capped at D-141's 12 s. The client timeout is that value
plus 500 ms. At zero remaining, the helper aborts without issuing another statement. One statement can wait several
times, so a 55P03 or 57014 error at any point maps to the class's timeout reply (503, or W5's sealed 503). Holds: keyed
holders take no RPC under a lock, so they hold for milliseconds, except a terminal-path request waiting on `cleanRoom`
(about 10 s, 166). Such a request holds no key, so no pair waiter stacks behind it.

**Mutual rise: the notice job (123, 144, 145, 163).**
- **Lock set.** The job takes R X, then reads consents, both W3 generations, the warm-up projection, removal, block and
  both account statuses in one statement. It locks no writer row. It writes only the `pair_notice` row (moved off
  `friendships`, C3).
- **State.** `pair_notice(announced_gen_a, announced_gen_b, reply_seen_a, reply_seen_b)`. A W3 write that returns
  mutual=true records `reply_seen_<side> = (gen_a, gen_b)` in its own writer row. The job compares the current
  generation pair with `announced`.
- **Rise.** If the pair is mutual, both accounts are active, and the generation pair differs from `announced`, the job
  sets `announced` and emits the friend hint and the `consent.mutual` push to each side whose `reply_seen` differs. So
  OFF-then-ON by F, even before any job runs, raises a new generation pair and a new rise (144).
- **Fall.** A fall writes nothing visible. Revoking is silent.
- **Producer.** The job is the only producer of rises. Warm-up edges stay with the request or sweep that persists
  `warmed_up_at` (as on main, `UPDATE ... WHERE warmed_up_at IS NULL`; only a simultaneous edge waits, and the edge
  changes both projections anyway). The warm event is therefore queued before that request's own echo, which keeps
  `consent-receipts.test.ts:785-813`, and before any rise, which needs warm-up.
- **Dispatch.** Events are queued after the job's COMMIT, in order, and reauthorized at dispatch (still mutual, same
  generation pair). A crash between COMMIT and dispatch drops the hint (the M1 delivery model); clients resync.
- **Queue.** Jobs are per pair and coalesced (one pending flag), with at most 2 concurrent, using W5's maintenance pool
  class. A 60 s sweep scans `(computed warm AND warmed_up_at IS NULL) OR (mutual AND gens <> announced)`.
- **Legacy.** Legacy ON (P X) keeps its in-request rise and also writes `announced`, so the job does not repeat it.
- **Projection.** Every consumer uses the single SQL warm-up function from round 2 (ring, VoIP, push, authorize, and the
  join check's `warmUp`).

**Lists and reads (148, 150).** GET friend-requests projects `expired` on read (`expires_at <= now`) and writes nothing
in the foreground. Only maintenance writes expiry, with SKIP LOCKED. GET `/v1/calls/:id` is a single-statement
projection: a ringing call past `ring_expires_at` reads as expired, and the sweep writes it. GET never takes call FU.

**Report FK** stays as in round 2: `call_refs`, backfilled and inserted with the call, with the party check preserved.

**Cutover** stays as in round 2, plus two changes:
- The legacy OFF follows the C S and live-call `FOR SHARE` rule from S2.
- The D-143 gate is S0-S5, T-030 slices 4-6 (W3 and v3), the legacy routes disabled, and W5 isolation. This note claims
  lock independence only. Timing independence comes from W5.

## 4. Paired requirements (HTTP against real Postgres)

**Park.** The test's own connection holds a lock that F's request reaches only after its own keys and rows:
- F's existing consents or W3 row `FOR UPDATE` (revoke or ON);
- F's call row;
- a held key.

F's class budget is raised to 30 s by test config, so F stays parked.

**Barrier (106).** For each of F's requests, poll until `pg_blocking_pids(F)` is non-empty. A request of F that is
blocked on something other than the park (main's account FU) still counts as parked: "F unresolved and blocked" is the
barrier, and it is reachable on every head.

**Oracle (107).**
1. **Completion.** V's transaction ends while every F backend is still blocked. The harness polls V's backend: pass if it
   goes idle, fail if `pg_blocking_pids(V)` ever contains an F backend. A wait on parked F is persistent, so the check is
   deterministic. W5's release delay comes after V's COMMIT and does not matter.
2. **Equality** with the idle twin: status, error code, and body after normalizing generated ids, `sentAt`, receipt
   nonces, token JWTs (the claims are compared except `exp` relative to ingress), and Date headers.
3. **Positive control.** Parking a conflicting request makes V wait.

**Regression guards** pass on main and stay green from S0 (162): H-safe and the four 161 orderings, H-102, H-103,
H-108, H-122, H-123 (legacy), and H-141.

**Turn green:**

| ID | Ordering | Red on | Green in |
|----|----------|--------|----------|
| H-2081a/b/c (v3) | F's v3 revoke parked; V's chat, settings PUT, v3 GET | main | S2 (after T-030 slice 6) |
| H-2044 (v3) | V OFF to F; F's revoke parked; F's G–F mint parked; V's v3 GET | main | S3 |
| H-101, H-124 | third-party block parked; V's V–X or V–F requests | main | S0 |
| H-121 liveness | H1 holds P S; the block waits; H2 (P S) queues behind the block | main | S0 |
| H-141 | V OFF; F's revoke parked; F retries an accepted request; V's chat | main | S0 |
| H-102 / D-147 | V and F mutual: (a) creation holds C X, F's OFF parked behind it; (b) F's OFF holds C S, V's POST waits, then refuses; (c) V's mint holds call FU, OFF waits; the call stays accepted, and no token is issued after the OFF commit; (d) the same with the join allow | main (b) | S2+S3+S4 |
| H-144 | mutual and announced; F OFF, then ON, before the jobs run; exactly one new rise | n/a (v3) | S2 |
| H-146 | one statement waits twice with 300 ms remaining: it aborts at the remaining time | main | S1 |
| H-147 | a repeated end during a slow successful `cleanRoom`: 200 after the close (D-141 test unchanged) | green | guard |
| H-148, H-150 | a stale pending row is held: GET lists `expired`; F's live-call mutation parked: V's GET call completes | main | S1, S3 |
| H-104, H-110, H-111 | as in round 2 | main | S5, S3, S3 |
| P-deadlock, P-static | the round-2 cases, plus transitional level 6, re-entrant keys in the join check, and session-advisory forms rejected | | S0, per slice |

## 5. Slices (one critical area each, about 400 changed lines including tests; strictly sequential)

0. **S0 membership fence** (`db.ts`, `friends.ts`, `locks.ts`, migration `lock_seq`; critical area: `safety/**`).
   - The pair helper takes A S and P S first.
   - Block, request create and request respond take P X, with no account FU, plus the prechecks.
   - Adds the harness, the regression guards, H-101, H-121, H-124, H-141, P-static and P-deadlock.
1. **S1** (non-critical): chat and authorize move to the keyed class (no account FU), sessions SH after the keys,
   foreground expiry projection, maintenance-only SKIP LOCKED, and the budget helper (H-146, H-148).
2. **T-030 slices 4-6**: W3 migration and owner rows, legacy dual-write, and the v3 routes on section 3's classes.
3. **S2** (`consent/**`): v3 and legacy OFF use C S and live-call `FOR SHARE`; the notice job and the `pair_notice`
   row; the single warm-up function; own NKU for settings (H-2081, H-144, H-102b).
4. **S3** (`calls/**`): C X for creation, the keyed `lockCall` (the join check stays on its prelock and re-acquires its
   held keys), `occupied` before the locks, GET as a projection, and the terminal path without keys (H-2044, H-150,
   H-110, H-111, H-102a/c).
5. **S4** (`rooms/**`, after the T-019 1d stack): mint probe before the locks with a one-statement recheck; the join
   prelock moves to keys and call FU together in this slice (H-102d).
6. **S5** (`safety/**`): `call_refs` for reports, removal of the transitional account FU and `lockAccounts` (H-104).

## 6. Open questions for the orchestrator

1. **OQ-1** Confirm the order above. Block moves first (S0), as both reviewers require.
2. **OQ-2** `cleanRoom`'s RPCs under the call lock stay T-016 backlog. The terminal path holds no key.
3. **OQ-3 Answered by D-147 (a).** OFF never ends a call.
4. **OQ-4** Accept the bounded residual: a genuine V–F membership transition waits for at most one in-flight V–F
   transaction, which holds no RPC.
5. **OQ-5** No timing in the gate. Timing independence rests on W5.
6. **OQ-6** The rule for `PROJECT.md`: account-wide transitions take A X, then freshly enumerate pairs and calls in ID
   order. No account FU after S5. Advisory locks are transaction-scoped only.
7. **OQ-7** No `packages/shared` change. `lock_seq`, `call_refs` and `pair_notice` are backend-only.
