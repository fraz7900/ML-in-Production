# T-019.1g · Sweep gates before `LIVEKIT_SWEEP_ENABLED` outside development and test

Design note only (design consultant, 2026-12-20; revision 1 after the #128 round-1 reviews T-019.98 and T-019.99,
which raised F-T-019-2201 to 2211 and 2221 to 2230, each cited where it is addressed). Written against #123 at 763d351
(`rooms/sweep.ts`, `rooms/join-check.ts`). Companion to `join-check.md` §1, §2, §4.5 (D-169 gate) and §8, and to
T-029's lock order (`docs/lock-coupling-design.md`, "Global order"). Rules: D-004 (check every join; accepted outage
gap), D-001 (no timer, deadline or alert settles a record), D-169 (2024 and 2025 are 1g gates), D-172 (pending; §2
gives the lock form 1g needs either way). The questions for the human are D-173, restated in §6.

**Invariant.** The §2 decision rules do not change. Nobody is *allowed* on less evidence than today. Every participant
whose database facts were read and show ineligibility is removed on that visit. Every check error fails closed as
today, except one narrow case: the database facts were **read** and all showed eligible, and only the LiveKit
room-generation comparison could not be completed (§1). Webhook joins are unchanged in every case.

## 1. F-T-019-2003 · Sweep check errors (with 2201, 2202, 2203, 2209, 2210, 2221, 2228, 2230)

**Failure mode.** Every sweep check error fails closed (removal from memory, or a pending/remove item that
`retryInbox` runs later without a new decision). One LiveKit blip during a visit therefore disconnects eligible
participants of live calls, and can do so again after recovery.

**Grounds (2230).** Every §2 step 4 ground is a database fact except one: (b) "the present room's SID and metadata equal
the retained `room_sid` and `room_nonce`". Database grounds include the participant mapping, call state,
`room_ready_at`, a null retained SID or nonce, pending provisioning or cleanup, **Rs ≠ retained `room_sid`** (Rs
comes from a successful observation probe, below), and eligibility. Any database ground that fails denies, whether or
not a probe result exists. Removal is bound to (Rs, Ps) (§4.2), so a denial without a probe is safe. Without a probe,
no repair is started.

**Observation (2202).** One snapshot read (no lock), then probe P1, `participants(R)`, probe P2. All three run after the
snapshot read, so both probes are valid §2 step 2 probes.
- Confirmed: P1 and P2 succeed with the same SID. Then Rs = that SID, and P2 is the decision probe for every listed
  participant and for the room-level rules.
- P2 failed (error): the listing is bound to Rs = P1's SID and P1 is the decision probe, in **deny-only** mode. Database
  denials proceed, bound to (P1 SID, Ps). If the room was replaced in between, §4.2 step 1 completes without touching
  anyone. Database-eligible participants are *undecided* (below). Nobody is allowed on a P1-only observation.
- P2 shows another SID: observe once more. If the result is still not confirmed, nobody in the room is decided this
  visit (`livekit_sweep_unobserved` count). P1 failed: the same, and no listing is taken.
- Room-level rules never depend on the listing (2209). A call that is not accepted needs no probe: cleanup is made due
  now. An accepted call uses P1 or P2 for the 1e `room_started` rules. An `exclusive` orphan keeps its pending inbox row
  as its cleanup record (§4.4). The undecided outcome applies only to sweep `participant_joined` rows, never to
  `room_started`, orphan or removal work.
- An unobserved room is no weaker than 1f (whose `observe` skips today). A persistent failure of the LiveKit room
  service is D-004's control-plane gap, because §4.2 removal also needs a successful list.

**Recommended rule (Q1 (a)).** A sweep participant check ends **undecided** only if **both** hold:
1. The database facts were read and all showed eligible. Two ways count as a read:
   - the decision transaction read them under the call lock;
   - the 5 s lock budget ran out, and a lock-free read-committed read of the same facts (statement cap 2 s) succeeded.
     If that read shows ineligible, it is a denial: removal from memory at once, then the fail-closed write (§2). If
     the read fails, fail closed.
2. Only ground (b) is unknown: the decision probe failed, or the observation was P1-only.

Every other error fails closed exactly as today (2201, 2221):
- a database error or a failed check-row insert (F-T-019-2026 stays);
- an uncertain COMMIT of any outcome (a computed denial always runs its removal from memory, R5);
- an R13 expiry.

**Strikes, durable and per visit (2203, 2228).** New table `livekit_sweep_strike(participant_sid PK, room_sid, strikes,
last_visit)`.
- Each undecided outcome commits `INSERT … ON CONFLICT DO UPDATE SET strikes = strikes + 1 … WHERE last_visit <
  EXCLUDED.last_visit`. `last_visit` is the room's visit stamp (§3), so a visit counts at most once.
- In the same transaction the sweep row is completed `WHERE work = 'check'` (a committed denial, R6, is never
  overwritten).
- A decided outcome (allowed or denied) deletes the strike row. If a strike row already shows `strikes ≥
  LIVEKIT_SWEEP_UNDECIDED_LIMIT` (default 1) from an earlier visit, the next undecided result fails closed instead.
- The table survives restarts: a new process cannot grant a fresh first miss. If the strike row cannot be read, that is
  a database error and fails closed.
- Pruning:
  - delete strike rows whose `room_sid` is absent from a *successful* full `rooms([])` listing;
  - delete the rows of a participant absent from a *confirmed* observation of its room;
  - an unknown listing clears nothing.
- Cap: when the table holds `MAX_SWEEP_STRIKES` (1024) rows, no new deferral is granted (fail closed).

**Provenance (2210, 2203).** The webhook accepts any event id up to 128 bytes, so a `swp_` prefix proves nothing.
- New column `livekit_inbox.origin` (`webhook` default, `sweep`), written only by the inserting code path. The
  undecided rule and the sweep dedup read it from the locked row. The webhook projection also rejects `swp_` ids
  (400, fixed count).
- `retryInbox` never applies the undecided rule. A sweep row is pending only after a late intake or a crash, and it
  gets a normal decision that fails closed on error. So nothing counts a strike outside a visit.

**Bound.** A participant whose database facts were read as ineligible is removed on that visit. A database-eligible
participant whose generation stays unconfirmed is removed at the (limit + 1)th consecutive undecided **visit**: the
second visit at the default, at most two cycles (§4; 30 s when latency is healthy). Every other case is as today.

**Tests (2207).** Real Postgres, with faults injected **by RPC role** (P1, list, P2, removal list, remove) and not by
call index. Every test asserts the fault's hit count ≥ 1 and the resulting rows (strike, inbox state and work, origin).
- Pair 1: an eligible callee with P2 failing ends undecided with 1 strike and no pending/remove row. Same fault with the
  callee suspended: denied on that visit and removed. Same fault with the call lock held 6 s by another session:
  suspended means immediate removal through the lock-free read, eligible means undecided.
- Pair 2: a failed check-row insert (`src/sweep.test.ts:219-232` replayed) and a lost COMMIT reply of a computed denial:
  both fail closed at once, as in 1f.
- Pair 3: with limit 1, a second consecutive undecided visit fails closed. With the removal list also failing, the
  fail-closed write commits pending/remove (it enters `upsertRemoval`). A backend restarted between the two visits
  still escalates. A visit plus a concurrent `retryInbox` count one strike, not two. An unknown listing does not clear
  the strike.
- Pair 4: P1 and the list succeed, P2 fails, every visit: a suspended B is removed on the first visit (deny-only). A
  replacement between P1 and the list, then P2 failing: no wrong-generation removal, and B is caught at the next
  confirmed visit.
- Pair 5 (2209): only `participants(R)` fails, repeatedly. The ended call's cleanup still runs, the `exclusive` orphan
  is cleaned, and `own_calls` ignores a foreign room.
- Pair 6 (2210): a stored webhook `participant_joined` with id `swp_x`, a probe error in `retryInbox`: it fails closed
  at once.
- The Opus 2003 block and Astra's R2 2003 file are committed first. Where their call-index triggers no longer hit the
  changed path (2207), a role-based twin is added next to them, and the originals stay.
- Existing tests that count RPCs by index (`src/sweep.test.ts:101-112`, the 2081 `blips === 3`) are rewritten to role
  counts with the same behavioural assertion. They are listed in the PR body for the reviewers, not deleted.
- Real LiveKit: the fault must be witnessed (hit count); the eligible control stays present and the suspended peer is
  confirmed absent with webhooks suppressed. Two-way tone continuity comes with the T-019.2a harness (§5).

## 2. F-T-019-2132 · The fail-closed write and the per-participant key (with 2121/2131, 2208, 2224, 2225, 2226)

**Failure mode.** Since D-169 the sweep fail-closed write takes `lockCall` under the 2 s record cap. When the call is
busy, which is exactly why the check failed closed, the write falls to the in-memory R10 set: one new entry and one
`livekit_removal_unpersisted` alert per visit.

**Rule (2224).** Deduplicate sweep removals on a per-participant key K(Ps) instead of the call lock.
- K is a new T-029 **level 11**, a leaf after `room_cleanup`/`room_provisioning` (level 10). Its key class is
  `(-2147483648, hashtext(Ps))` in the two-int4 keyspace. INT_MIN as the first int cannot equal A `(0, seq)`,
  P `(lo, hi)`, C `(lo, -hi)` or R `(-lo, hi)` (seq ≥ 1), and it stays out of the bigint fence and migration keys.
- K is transaction-scoped and exclusive. While holding K, a transaction may only:
  - run non-locking reads (the dedup lookup);
  - write rows it already holds;
  - write its own `livekit_sweep_strike` row, which only K(Ps) holders ever write, so there is no wait.
  It takes no other lock and waits on no row.
- A hash collision only serializes two participants for one short DB-only section.
- T-029 gains a P-deadlock case and a P-static rule for this (nothing after K; keys sorted).

**Lock form (2225).** The fail-closed write first secures its own inbox row (level 1) with
`INSERT … ON CONFLICT (event_id) DO UPDATE SET event_id = EXCLUDED.event_id`. That form locks the row whether it was
just inserted, committed earlier, or committed late by an uncertain intake. `DO NOTHING` takes no row lock and would
bring back the 2121 cycle through K. Order: own row → K → dedup read → write own row. It never takes A or P keys,
accounts or calls, so 2121/2131 cannot arise on this path whether D-172 is answered (a) or (b). R10 retries use the
same write.

**Room decision order (2208, with §4).** A room unit's one decision transaction takes:
1. all its inbox rows, in `event_id` order;
2. the A and P keys, then account FU and call FU, as `lockCall` does;
3. `room_cleanup`;
4. K for every denied participant, sorted and distinct.
Then it runs the dedup reads and writes only its own rows. No step after the first K waits on a row.

**Tests (2226).** Assertions use NOWAIT, not `pg_locks` (row locks live in tuple headers).
- A test control pauses the fail-closed write after K. From a second session, `SELECT … FOR UPDATE NOWAIT` on both
  accounts and the call succeeds.
- Call and accounts held 7 s (beyond the 5 s decision and the 2 s record windows): an escalated fail closed commits
  pending/remove, with no R10 entry and no unpersisted alert.
- A concurrent denial and fail closed for one (Rs, Ps) leave exactly one pending/remove row (the 2061/2081 tests stay).
- Two denied participants listed in reverse order, plus a concurrent `retryInbox` holding one of their rows: no
  `40P01`.
- `pr123-d169-astra-2121.test.ts` stays as a regression test. A twin using `DO NOTHING` is a negative control that
  must deadlock.

## 3. F-T-019-2024 · Fair room queue (with 2204, 2223)

**Failure mode.** The name cursor wastes slots after turnover (a room present throughout is missed for two passes). It
also moves only when a whole batch succeeds, so one room that fails every pass pins it.

**Rule.** A persisted FIFO replaces `livekit_sweep_cursor`. The old table is left unused; nothing is dropped.
- New table `livekit_sweep_queue(room_sid PK, room_name, stamp bigint)` and a persisted sequence `sweep_stamp`.
- **Arrival:** each successful `rooms([])` listing adds every unseen in-scope SID with `stamp` = the sequence's
  current `last_value` (no new value is drawn). It prunes rows whose SID is absent. A failed listing changes nothing.
- **Visit:** a worker takes the eligible row with the smallest (stamp, name) and sets `stamp = nextval` *when the visit
  starts*, whatever its outcome. Eligible means not in flight and not started within the last revisit period (§4).
- Why the first page cannot repeat (2204, 2223): every stamp assigned by a visit is larger than every waiting room's
  stamp. Trace with four rooms (a, b, c, d) all at stamp 0 and room for two per round: a and b become 1 and 2, so c and
  d (0) go next. A room that keeps failing goes to the back and pins nothing.
- **Bound:** later arrivals queue behind a present room, and the rooms ahead of it only leave, so it is visited within
  ⌈N_max / k⌉ rounds, where k is the *effective* number of visits per revisit period (§4), not a configured page size.
- **Restart:** the queue and the sequence are in Postgres, so progress survives restarts. A crash loses at most the
  visits that were in flight, which are already re-stamped and go to the back. The queue is a scheduling hint, not a
  record (D-001 does not apply), and only a successful listing prunes it.

**Tests.** Real Postgres, scripted listing:
- `pr123-astra-2024.test.ts` and `pr123-r2-astra-2024.test.ts` unchanged;
- the four-room trace above, also with a fresh scheduler after every round (restart);
- a seeded random turnover test asserting ⌈N_max/k⌉ for every room present throughout;
- a room that fails every visit does not delay the others;
- N ≤ k covers every room each round.

## 4. F-T-019-2025 · Per-room unit and an honest bound (with 2205, 2206, 2209, 2222, 2227)

**Failure mode.** Serial `room_started` probes, then four participant workers, then removals inside the unit: the last
of 17-49 rooms is reached after about 20 s at 1.3-1.75 s per RPC, and a long pass makes the single-flight scheduler
skip the next tick.

**Rule.**
- **Unit.** Snapshot read; P1, list, P2 (§1; one more observation only when P2 shows a new SID); then ONE decision
  transaction for the room-level rules and every listed participant (§2 order). Removals leave the unit: the committed
  pending/remove items start a detached §4.2 pass at once, under their own limiter of 4, with `retryInbox` as the
  backstop.
- **Two stages, two caps (2227).** The RPC stage runs under `LIVEKIT_SWEEP_RPC_WORKERS` (R, default 8). The decision
  stage runs under a sweep DB semaphore `LIVEKIT_SWEEP_DB_SLOTS` (S, default 4, at most 4). So at least 6 of the 10
  pool connections stay free for webhook intake, `retryInbox`, R10 and the API.
- **No passes, no skipped ticks (2206).** The scheduler is work-conserving. Workers take the next eligible queue row
  (§3). A room is eligible again only one revisit period I (`LIVEKIT_INVENTORY_INTERVAL_SECONDS`, 15 s) after its last
  start. The inventory listing runs on its own I-second timer, single-flight, and feeds the queue. Nothing waits for a
  "pass" to end, so no tick is skipped. `LIVEKIT_INVENTORY_ROOMS_PER_PASS` is retired.

**Bound (2205, 2222).** Symbols:
- r: admin RPC time, capped at 2 s.
- d: decision transaction time, at most the 5 s lock budget plus the 2 s commit wait, so 7 s.
- N: in-scope rooms.
- T_rm: time to confirmed absence, at most the 5 s removal budget when LiveKit is healthy.

Formulas:
- per-room unit W = 3r + d;
- cycle T = max(I, N·3r/R, N·d/S);
- a participant who needs removal and is in a listed room is confirmed absent within **T + W + T_rm**;
- add I for a room the listing has not yet seen.

| Case | r | d | T | W | Bound |
|---|---|---|---|---|---|
| Local or healthy, N = 50 | 0.05 s | 0.05 s | 15 s (N·3r/R ≈ 0.9 s) | ≈ 0.2 s | ≈ 15.2 s + T_rm |
| Reviewers' slow LiveKit, N = 49 | 1.75 s | 0.1 s | ≈ 32 s (49·5.25/8) | ≈ 5.4 s | ≈ 37 s + T_rm |
| Every RPC and lock at its cap, N = 50 | 2 s | 7 s | 87.5 s (50·7/4) | 13 s | ≈ 100 s + T_rm |

The effective visits per period are k = min(R·I/(3r), S·I/d): about 22 at r = 1.75 s, not 50. The original
"≤ 15 s + removal" holds only in the first row. That is why the measured r and d (T-019.2c, §5) decide the documented
number (Q2).

**Tests.** Real Postgres, latency injected by role, with each row of the table as a test. Each one:
- asserts confirmed absence of a suspended callee in the worst queue position within the formula's bound;
- asserts that no inventory tick is skipped and the next listing runs on time;
- asserts ≤ 3 observation RPCs per room (one more only with a new SID);
- asserts that webhook joins are still decided while 8 sweep rooms wait on a held call lock (2227).
- The 2025 reproductions are committed unchanged. Under Q2 (a), their 20.1 s assertion is replaced by a twin that
  asserts the formula's value at their latency (as D-160 did for 1921); the originals are kept, marked as superseded.

## 5. Slices and measurements (2211, 2229)

Each slice is about 400 changed lines or fewer including tests, has one critical area, and commits its tests first.

| Slice | Area | Content |
|---|---|---|
| 1g-a | rooms | `origin` column and `swp_` rejection; K(Ps) as level 11 with the `DO UPDATE` row lock (folds in D-172's fix if not landed); NOWAIT and 2121 tests (§2) |
| 1g-b | rooms | §1 grounds, undecided rule, lock-free read, strike table, pruning; tests (§1) |
| 1g-c | rooms | §3 persisted queue and inventory feed; turnover and restart tests |
| 1g-d | rooms | §4 unit, two stages, revisit period, detached removal; latency-table tests |
| 1g-e | rooms | §5 `exclusive` scope and orphan handling (§4.4) in webhook and sweep |
| 1g-f | config, infra | §1 startup-rule matrix; validation of the new settings; Compose override; reachability checks |

- 1g real-LiveKit tests assert presence and absence only. Tone continuity and T6 timing need the T-019.2a harness and
  run there.
- T-019.2c adds one measurement: admin RPC p50, p99 and max (ListRooms by name, ListParticipants, RemoveParticipant),
  alone and at 4, 8 and 16 concurrent; the error rate over a soak; decision-transaction p99 under sweep load; and T_rm.
- The README then states the §4 bound with the measured numbers. Nothing from T-019 is deployed outside development
  and test until that is recorded and accepted.

## 6. Open questions for the human (D-173, restated)

1. **Sweep check errors (F-T-019-2003).** When the sweep re-checks a connected participant and one LiveKit room probe
   fails, what should happen? In every option, webhook joins keep failing closed (D-004) and a database error fails
   closed.
   - (a) RECOMMENDED: defer only a participant whose database facts were actually read (under the call lock, or by a
     lock-free read when the lock wait ran out) and all showed eligible, when only the room-generation comparison is
     missing. A second consecutive undecided visit fails closed. The count is kept in the database, so it survives a
     restart and counts once per visit. Anyone the database shows ineligible is removed on that visit. One LiveKit blip
     then no longer disconnects eligible callers. The extra delay for an eligible participant in an unconfirmed room is
     at most one sweep cycle (15 s when latency is healthy).
   - (b) Fail closed at once, as now. Every admin-RPC error during a visit disconnects the eligible participants of
     that room, and the queued removal may disconnect them again after recovery.
   - (c) Defer with no limit. Not recommended: no bound.
2. **Sweep removal bound (F-T-019-2025).** The design promised "≤ 15 s + removal" at M1 scale. With per-room work,
   lock waits and removals counted honestly, the bound depends on LiveKit and database latency.
   - (a) RECOMMENDED: document the bound as a formula: cycle + per-room unit + removal, where the cycle is the longest
     of the 15 s revisit period, N·3r/8 and N·d/4. That is about 15 s + removal on healthy local latency, about 37 s at
     1.75 s RPCs, and about 100 s if every RPC and lock wait hits its cap. Tests assert the formula at those latencies,
     and the README records the value at the measured latency. The 2025 reproductions gain formula twins (as D-160).
   - (b) Keep "≤ 15 s + removal" as a guarantee. It is achievable only when measured latencies are near the first case.
     The sweep could then not be enabled wherever measurements miss it, and it can never hold at the RPC caps.
   - (c) Promise only a visit bound (every connected participant is re-decided once per cycle), with no time figure.
3. **Slicing and release.** The 1g gates need LiveKit latency and error numbers that only T-019.2 measures.
   - (a) RECOMMENDED: six slices, 1g-a to 1g-f (§5). Five are rooms slices of about 400 lines or fewer each, and one is
     config and infra. Land them with provisional defaults. Add the admin-RPC latency, error-rate and decision-time
     measurement to T-019.2c. Deploy nothing from T-019 outside development and test until T-019.2c records the
     measured bound and it is accepted.
   - (b) Hold all of 1g until T-019.2 has measured. T-019.2 would then run on 1f's sweep code, which 1g changes.
   - (c) Two larger slices (rooms, then config). Not recommended: breaks the 400-line and one-critical-area rule.
