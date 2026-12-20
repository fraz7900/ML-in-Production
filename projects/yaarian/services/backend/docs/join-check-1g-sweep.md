# T-019.1g · Sweep gates before `LIVEKIT_SWEEP_ENABLED` outside development and test

Design note only (design consultant, 2026-12-20). Written against #123 at 763d351 (`rooms/sweep.ts`,
`rooms/join-check.ts`). Companion to `join-check.md` §1, §2, §4.5 (gate for 1g, D-169) and §8. Governing rules:
D-004 (check every join; accepted outage gap), D-001 (no timer, deadline or alert settles a record), D-169 (2024 and
2025 are 1g gates), D-172 (pending; this note assumes its option (a): the fail-closed write takes the inbox row
first by insert-or-lock). Open human questions are in §6; nothing here is decided until they are answered.

**Invariant kept by every option below.** The §2 decision is unchanged: nobody is ever *allowed* on less evidence than
today, and every participant whom the database shows ineligible is still removed. What changes is only what the
*sweep* does when it cannot decide, and how fast and how fairly it reaches each room.

## 1. F-T-019-2003 · A sweep check error fails closed every 15 s

**Failure mode.** Each listed participant gets a synthetic `participant_joined` row and `decideOrFailClosed`. Any
check error (a failed or slow `rooms([R])` probe, a DB error, the 5 s lock budget) removes the participant, or leaves
a pending/remove item that `retryInbox` executes later *without a new decision*. The webhook path pays this once per
join; the sweep pays it for every connected participant on every pass, so one control-plane blip drops eligible
participants of live calls, and the queued removals drop them again after LiveKit recovers.

**Key observation.** The probe is needed only to *allow* (§2 step 4 b, c: current generation, Rs equals it) and to
start a repair. Every denial ground except the generation match is a database fact: no participant mapping, call not
accepted, cleanup or provisioning pending, eligibility (blocked, suspended, consent, friendship, warm-up). Removal is
bound to (Rs, Ps) (§4.2), so a DB denial needs no probe.

**Options.**
- (A) Keep fail closed; record the availability cost in §8. Simple; turns every blip into dropped calls.
- (B) Sweep checks only: a check error is *inconclusive*; leave the participant to the next pass. No dropped calls;
  but a participant whose checks keep failing is never decided (unbounded, and a DB-ineligible one may stay).
- (C) Recommended: DB denial first, inconclusive only for a DB-eligible participant, bounded escalation.
  1. Under the call lock, evaluate the DB conditions before the room comparison. If any denies, deny as today, with
     or without a probe result (sweep and webhook alike; for webhook joins this changes no outcome).
  2. If all DB conditions pass and the probe failed, the outcome is `inconclusive`. A webhook join turns it into a
     check error and fails closed exactly as today (§1, D-004 unchanged). A `swp_` row is completed with
     `UPDATE … WHERE state='pending' AND work='check'` (a late committed denial, R6, is never overwritten) and counts
     `livekit_sweep_inconclusive`. A check that could not reach the DB facts (lock budget exhausted, DB error, the
     check-row insert failed: today's `removeUncheckable`, F-T-019-2026) is also `inconclusive` for `swp_` rows.
  3. Escalation: a process-local map keyed by participant SID counts consecutive inconclusive sweep results. At
     `LIVEKIT_SWEEP_INCONCLUSIVE_LIMIT` (default 1) the next inconclusive result fails closed as today. A decided
     outcome or an absent participant clears the entry. A restart clears the map; the startup pass begins a fresh
     count, so the bound restarts with the process (as the R10 set does).
  4. `retryInbox` applies the same rule to `swp_` check rows (one shared map), never a blind fail closed.
  Bound: a DB-ineligible participant is removed on the same pass as today; a DB-eligible participant whose room
  cannot be confirmed for `limit + 1` consecutive passes is removed. D-001: the completed `swp_` row is a pass-scoped
  check whose obligation moves to the next pass; no timer settles a cleanup, provisioning or removal record.

**Tests (each red on 763d351, green after).** Real Postgres, fault-injecting transport; the 2003 block of
`pr123-opus-2002-2003.test.ts` committed unchanged as the first test.
- One failed decision probe, eligible callee of a live accepted call: not removed, no pending/remove row, one
  `livekit_sweep_inconclusive`; the next healthy pass allows. *Pair:* same fault, callee suspended: removed in that
  pass.
- `limit + 1` consecutive failed probes: removed on that pass (path `fail_closed`).
- Sweep check with the call lock held 6 s by another session: inconclusive, nothing retained in memory, no
  `livekit_removal_unpersisted`. *Pair:* the same webhook join still fails closed (existing tests stay).
- A late committed denial (AT-late-commit style) is not overwritten by the inconclusive completion.
- Real LiveKit: one admin-RPC fault during a pass leaves a two-party call connected (§6 T3 tone keeps flowing).

**Numbers needed.** Admin RPC error rate and blip length on the project's LiveKit (a soak of probes) to confirm
`limit = 1` (tolerates one blip, bounds a persistent fault at two passes).

## 2. F-T-019-2132 · The fail-closed write waits for a busy call lock

**Failure mode.** Since D-169, `upsertRemoval` for a `swp_` item runs `removalAlreadyPending` → `lockCall` under the
2 s `recordStep` lock timeout. A sweep check that failed closed *because* its 5 s budget ran out on a busy call
usually misses the 2 s wait too and falls to the in-memory R10 set (alert, 256 cap), one new entry per pass.

**Options.**
- (A) Longer cap for this step. Breaks R9's single record cap; the caller still waits behind the same holder.
- (B) Insert a duplicate when the lock is busy. Reintroduces F-T-019-2061 row growth under sustained contention.
- (C) Recommended: dedup on a per-participant lock instead of the call lock. Both writers of a `swp_` removal take
  `pg_advisory_xact_lock(hashtext('swp_rm:' || participant_sid))` as their *last* lock: the denial (inbox row →
  accounts → call → advisory) and the fail-closed write (inbox row by insert-or-lock per D-172 (a) → advisory). The
  fail-closed write never takes accounts or the call, and nobody waits for a row while holding the advisory lock, so
  no cycle is possible; it holds no RPC and waits only for a short DB-only section. With §1 (C), a busy call already
  makes the sweep check inconclusive, so this path runs only on escalation.

**Interaction with F-T-019-2121/2131 (D-172).** If D-172 (a) lands as assumed, 1g keeps its insert-or-lock first step
and replaces its `lockCall` with the advisory lock; the cycle cannot arise on this path at all. If D-172 is answered
(b) instead, 1g must make the same change, since it closes 2121 as a side effect. Either way Astra's
`pr123-d169-astra-2121.test.ts` stays as a regression test (no `40P01`).

**Tests.** Call and both accounts held 6 s by another session; an escalated `swp_` fail closed persists
pending/remove within the 2 s cap, with no R10 entry and no `livekit_removal_unpersisted` (red today). *Pair:* a
concurrent denial and fail closed for the same (Rs, Ps) leave exactly one pending/remove row (the 2061/2081 tests stay
green). A `pg_locks` assertion: the fail-closed write holds no `accounts` or `calls` row lock.

**Numbers needed.** None from LiveKit. Lock hold times of live-call holders (token route, `prepareRoom`) under load,
from T-019.2, tell how often §1's lock-budget case occurs.

## 3. F-T-019-2024 · Page turnover breaks the cycle bound

**Failure mode.** The cursor is a room name. A partial tail after it fills a pass with fewer than
`LIVEKIT_INVENTORY_ROOMS_PER_PASS` rooms and the next pass restarts at the top, so a continuously present room can be
missed for two passes (Astra R2: four rooms, batch two). A second gap seen in reading `sweepPass`: the cursor moves
only when the whole batch succeeds, so a room that fails every pass (for example a persistent insert error) pins the
cursor and starves every later room.

**Options.**
- (A) Fill the batch by wrapping (take the remaining slots from the top). Fixes both saved reproductions and, while
  in-scope rooms ≤ batch size (M1), every pass covers every room. Above that, rooms arriving just after the cursor
  can still push a given room back without bound.
- (B) Recommended: oldest-visit-first queue. In memory (single instance, M1), keyed by room SID: `lastVisited` pass
  number, with a first-seen pass number for new rooms. Each pass takes the `size` listed in-scope rooms with the
  oldest (lastVisited ?? firstSeen), ties by name, and stamps them *when started*, whatever their outcome. A
  continuously present room is then visited within ⌈N_max / size⌉ passes under any arrival and departure pattern, a
  failing room cannot pin the cycle, and N ≤ size still covers all rooms per pass. A restart begins a fresh cycle at
  the startup pass. `livekit_sweep_cursor` (a scheduling hint only) becomes unused; it is not a record, so D-001 does
  not apply.

**Tests.** Real Postgres with a scripted listing (no LiveKit needed): `pr123-astra-2024.test.ts` and
`pr123-r2-astra-2024.test.ts` committed unchanged and green; a seeded randomized turnover test asserting the
⌈N_max/size⌉ bound for every continuously present room; a room whose decision fails every pass does not delay others.
One real-LiveKit test: 3 rooms, size 50, every pass checks all of them.

**Numbers needed.** None measured; the M1 room estimate (product) decides whether N ≤ 50 holds.

## 4. F-T-019-2025 · Slow per-room work misses "≤ 15 s + removal"

**Failure mode.** Per room the pass runs: a serial `room_started` decision with its own probe, then (four rooms at a
time) probe, list, probe, and one probe per participant decision. At 1.3-1.75 s per RPC (under the 2 s cap) the last
of 17-49 rooms is reached after about 20 s, and a pass longer than the interval skips the next tick.

**Arithmetic.** The literal bound needs the pass to reach the target room almost at once after the tick. Even with
3 RPCs per room, at the 2 s cap 50 rooms need about 25 concurrent rooms to finish within 15 s. So the bound depends on
measured latency, not only on code.

**Options (combinable).**
- (A) Fewer RPCs per room: one snapshot read, probe, list, probe (the second probe both confirms the listing's
  generation, F-T-019-2021, and serves as the §2 step 2 probe, being taken after the snapshot); then ONE transaction
  under the call lock decides `room_started` and every listed participant. 3 RPCs and 1 lock per room instead of
  3 + 1 + one per participant. The outdated-snapshot retry of §2 step 2 applies to the whole room.
- (B) Bound the whole per-room unit by one limiter, concurrency `LIVEKIT_SWEEP_CONCURRENCY` (default 8; DB use per room
  is one short transaction, so the pool of 10 is not the limit; LiveKit admin concurrency is).
- (C) Time-budgeted pass: start no new room after `LIVEKIT_SWEEP_PASS_BUDGET_MS` (default 7.5 s: the interval
  minus one room's worst case, three 2 s RPCs plus its decision transaction); rooms not started go first next pass
  (§3 queue). Passes then never skip a tick.
- (D) Restate the bound in measured terms: a connected participant who needs removal is removed within one interval
  plus one pass budget plus removal time when all in-scope rooms fit one pass, else within ⌈N / rooms-per-pass⌉
  passes. At defaults ≤ 15 + 7.5 s + removal; at measured local latency (tens of ms) close to 15 s + removal.
- (E) Keep "≤ 15 s + removal" literally: interval 7.5 s with (A)-(C), doubling admin RPC load.

**Recommendation.** (A) + (B) + (C), and (D) as the documented bound (needs Q2). Under (D), Astra's and Opus's 2025
reproductions are replaced by tests of the restated bound, as D-160 did for 1921; no existing test is weakened.
Context: once T-025 (`finish-on-ineligibility.md`) lands, suspension, ban, consent and unfriending end calls at once,
so this bound then covers only lost or malformed join events.

**Tests.** Real Postgres, transport with injected latency: 49 rooms at 1.75 s per RPC, suspended callee in the last
room: removed within the restated bound; the pass starts no room after the budget and the next tick is not skipped;
RPC recorder shows ≤ 3 RPCs per room plus removals; a room regenerated between the two probes is listed again or
skipped (the 2021 test stays). Real LiveKit: T6 (sweep backstop) with 50 staged rooms at measured latency.

**Numbers needed (T-019.2).** p50/p99/max of `rooms([R])`, `participants(R)` and `remove` on the project's LiveKit,
alone and at 4, 8 and 16 concurrent admin RPCs; T6 removal time (path `sweep`, absence confirmed). None of T1-T7
measures admin latency under concurrency or the error rate (§1); T-019.2c needs one added measurement (Q3).

## 5. Slices

The four gates change `rooms/` (critical) while 1g is planned as config and infra with no critical area. Split it:
**1g-i** (rooms, critical, about 350 lines: §1-§4 with their tests, reproductions committed first) and **1g-ii**
(config and infra: §1 startup rule matrix, §5 scope, override and reachability checks, as briefed). The new settings
(`LIVEKIT_SWEEP_INCONCLUSIVE_LIMIT`, `LIVEKIT_SWEEP_CONCURRENCY`, `LIVEKIT_SWEEP_PASS_BUDGET_MS`) are validated in
1g-ii with provisional defaults that T-019.2c confirms or changes.

## 6. Open questions for the human

1. **Sweep check errors (F-T-019-2003).** When the sweep cannot finish a check for a participant whom the database
   shows eligible (a LiveKit probe error, a busy call lock), what should it do? Webhook joins keep failing closed in
   every option, and a participant the database shows ineligible is always removed.
   (a) RECOMMENDED: leave that participant to the next pass, and fail closed if the next pass also cannot decide
   (at most two passes, about 30 s); one control-plane blip no longer drops live calls.
   (b) Fail closed at once, as now, and document that every blip during a pass disconnects eligible callers.
   (c) Leave the participant until a check succeeds, with no limit (unbounded; not recommended).
2. **Sweep removal bound (F-T-019-2025).** The design promises "≤ 15 s + removal" at M1 scale, which at LiveKit's
   2 s RPC cap no reasonable concurrency meets. Which bound should 1g implement and test?
   (a) RECOMMENDED: one interval plus a pass time budget plus removal (≤ 15 s + 7.5 s + removal at defaults; near
   15 s at measured local latency), with the 2025 reproductions replaced by tests of that bound.
   (b) Keep "≤ 15 s + removal" by halving the interval to 7.5 s (twice the admin RPC load on LiveKit).
   (c) Keep "≤ 15 s + removal" by raising concurrency to about 25 rooms at a time (unmeasured load on LiveKit).
3. **Sequencing.** The 1g gates need LiveKit latency and error numbers that only T-019.2 (after 1g) measures.
   (a) RECOMMENDED: split 1g into 1g-i (rooms, the four gates) and 1g-ii (startup rule, scope, override), land both
   with provisional defaults, add one admin-latency-and-error measurement to T-019.2c, and deploy no T-019 code
   outside development and test until T-019.2c confirms the defaults.
   (b) Hold all of 1g until T-019.2 has measured, then implement with final numbers (T-019.2 then runs on 1f).
   (c) Land 1g as one slice now with defaults from local measurements only.
