# Per-resource revision for call settings and consent (T-026 Step 0)

Status: design note, no code; fix pass 1 (`tasks/T-026.fix1.md`). Branch base dd3e87c. Code is cited on `origin/main`
dd24e8d (its code equals b6f9903, where T-023 slice 1 landed). Sources: `tasks/T-026.md`, D-039, D-040, D-053,
F-T-018-303, F-T-023-3/5/101, F-T-026-1..7 (`ship/reviews/T-026.1.json`), `apps/mobile/docs/client-sync.md`,
`services/backend/docs/finish-on-ineligibility.md` §3 (T-025 lock order).

**The rule.** Every server value of a resource that is sent to a client carries `revision`, an integer >= 1. For one
resource and one viewer, the revisions sent never decrease, and one revision names exactly one value. A client applies a
value whose revision is higher than its confirmed one and discards one that is equal or lower, whatever its source (GET
reply, PUT reply, event). There are no hints.

## 1. Granularity and privacy

Call settings: one counter per account; only the account itself sees it. Consent: one revision per (friendship,
viewer), never one shared per friendship (that would move on the friend's toggles while the viewer is off). Two
per-viewer schemes were evaluated. V is the viewer and F the friend.

**Scheme A (round 1): counter.** +1 whenever V's projection (`mine`, `mutual`, `warmedUp`) changes. The facts:

1. *Missed period:* V on and offline; F enables, then disables. F's event to V is dropped by `authorize` at delivery
   (`consent/routes.ts:96-101`). V's next GET shows +2 with `mutual: false`, so V learns that a brief mutual period
   happened.
2. *Revealed silent revoke, no polling:* V on, F on, V holds `mutual: true` at r. F revokes (V goes to r+1 silently),
   then re-enables (V goes to r+2, and the ordinary `consent.updated` of `consent/routes.ts:94-101` is delivered). V
   receives the value it already shows, at r+2. Without revisions this event carries no information; with them it
   reveals a silent revoke and re-enable.
3. *Countable:* each hidden cycle adds 2; k cycles give +2k.
4. *What V may know anyway:* while V's own toggle is on, `mutual` equals F's current toggle by design, so V learns F's
   current toggle on every read. Scheme A adds F's toggle history between V's observations (which V could only get by
   polling). While V's toggle is off, V's projection does not depend on F: no bump, nothing learned.

Scheme A is simple (two columns, a bump in each write), but facts 1-3 break the spec constraint ("no revision reveals
another account's activity") and the intent of "revoking is silent".

**Scheme B (recommended): served watermark.** Per viewer store `served_rev` and `served_value`, the last pair marked
as sent. The current revision is derived, never stored: `rev = served_rev` if the current value equals
`served_value`, else `served_rev + 1`. Marking (`served := (rev, value)`) commits before the pair is sent:

- GET and PUT replies and own-session events (the PUT's own event and the warm-up events to both sides) are marked
  in the write's transaction. `change()` commits before the reply and dispatches events after commit
  (`delivery.ts:220-225`).
- A friend event (consent became mutual) is NOT marked at commit. Its queued job first runs its own transaction
  (`lockActiveFriendship`, as `authorize` does): if consent is still mutual AND the current pair equals the event's
  pair, mark and commit, then call `delivery.event` as today; otherwise drop it. Marking cannot happen inside
  `authorize`: the per-socket send runs inside that transaction before it commits (`delivery.ts:276-294`).

*Proof.* (i) `served_rev` never decreases. A pair is marked only when it is current, and the current revision is
`served_rev` or `served_rev + 1`. (ii) Every pair that is sent was marked before it was sent, so sent revisions follow
mark order. A delayed older pair has a lower revision and is discarded by the client. (iii) Uniqueness: once (k, X) is
marked, `served_rev >= k` from then on. A later current pair has revision k only if `served_rev = k`, and then its value
equals `served_value`, which is X. Re-marking at k therefore needs the value X. (iv) No information: apart from delayed
older pairs, every sent revision is `top_rev` or `top_rev + 1` (where `top` is the highest pair V was sent earlier),
depending only on whether the value differs. It is a function of V's own earlier pairs and the current value.

Facts 1-3 vanish: hidden cycles roll back to the served pair, so V sees +0 with an unchanged value, exactly as without
revisions. Both steps are necessary. In the model (below), sending a friend event without marking, or marking a stale
pair, breaks uniqueness and leaves the client holding a wrong value.

*Cost of B over A:* 4 columns instead of 2; a conditional `UPDATE` of the served columns on the first consent GET
after a change; one extra short transaction (both account locks, no RPC) per friend mutual event. Every mark runs under
both account locks, which consent GET/PUT already hold (`friends.ts:59-77`), so the friendship row is still locked only
by their holders: no new lock order and a negligible T-019/T-025 lock budget addition. Delivery stays best effort: a
friend event lost before its mark (queue drop, restart) stays hidden. One lost after its mark (socket closed, buffer
full, restart, send-time `authorize` failing) is over-marked: safe for ordering, and the only case where fact 1
reappears. Marks are per account, so one of V's sessions can see a jump for a pair another of its sessions was shown.
Spec acceptance 2's "bumps exactly once per changed projection" becomes "one above the served revision" (O4).

**Recommendation: B.** It meets the privacy constraint exactly (zero information, model check 6), the mobile side is
identical to A, and the extra cost is bounded and lock-neutral. The human decides (H2).

**Model** (scratch copies, results in the PR body). The reviewer's model run as is (it models A): checks 1-4 FAIL.
The adapted copy for B: checks 1-3 PASS. Round-1 checks 2-3 asserted a jump of exactly 1; B gives 0, which is
stronger, and the copy asserts 0. Check 4 (`puts` `[]`) PASSES as the correct outcome (H1). Random-schedule checks 5-7
(monotonic, unique, zero information, client converges; 2000 seeds) PASS. Two mutants (send before mark; mark a stale
pair) fail checks 5-7.

## 2. Storage, migration, lock order

- **Migration** (next free number when slice 2 starts; T-019's branch holds `010_room_generation.sql`):
  `friendships.consent_served_revision_a/_b` (`integer NOT NULL DEFAULT 1 CHECK (>= 1)`),
  `friendships.consent_served_value_a/_b` (`smallint NOT NULL DEFAULT 0`, bits mine=1, mutual=2, warmedUp=4; 0 is the
  projection of a new friendship), and `accounts.call_settings_revision` (`integer NOT NULL DEFAULT 1 CHECK (>= 1)`).
  The migration sets each existing served value to that side's current projection, so every existing resource starts
  at revision 1. Not on `consents`: that row is deleted on disable. `integer` keeps node-pg returning numbers; past
  the maximum the write fails, never wraps. Settings GET is one `SELECT`; consent GET only marks (a warm-up inside it is
  a write).
- **Lock order unchanged** (T-025 §3: accounts → friendship, consent and block rows → call → cleanup). Every consent
  writer and marker holds both account locks first: `lockFriendship` (`friends.ts:59-66`), `lockCall`
  (`calls/routes.ts:46`), `warmEligibleFriendships` (`consent/routes.ts:58`), block (`safety/routes.ts:35`). In the
  consent PUT the mark comes before T-025.2's call-row lock. The settings PUT locks only its own account row (below).

## 3. Events: add `call_settings.updated` now (recommended)

`consent.updated` carries the recipient's own pair (marked as in section 1). Add
`call_settings.updated { settings: CallSettings }` for the account's own sessions, sent only when the settings revision
went up. Contract changes are the costly step, so it goes in the same PR. With revisions it applies directly. It has no
privacy cost. Delivery stays best effort; refresh on reconnect and on foreground still covers a drop.

## 4. Conditional writes: not now (later T-014)

Revisions order replies; `If-Match` is not needed for that. Consent is one absolute boolean. Settings stay
last-writer-wins across devices (accepted M1 limitation). Request bodies never carry `revision` (strict), so T-014 can
add `If-Match: <revision>` (412 → re-read, re-merge) as a header only.

## 5. Backend rules (slice 2)

| Write or read | Reply | Events and marks |
|---|---|---|
| Consent PUT (`consent/routes.ts:78-107`) | my projection + derived revision, marked | own event on every PUT (`:93`, unchanged), same pair. Friend event only when it made consent mutual (`:94-101`), marked at delivery (section 1). A revoke changes nothing on F's side: F's derived revision moves only if F's value differs from F's served value |
| `warmUp` (`:21-45`; called from consent GET/PUT, `chat.ts:19, 51`, `calls/routes.ts:248, 313`, `rooms/routes.ts:32`, `:57-60`) | a GET or PUT that warmed returns the new pair | each side its own projection, marked in the transaction |
| Consent GET (`:67-76`) | value + derived revision | marks if the served pair differs |
| Settings PUT (`:115-124`, today a bare autocommit `UPDATE`) | values + revision | moves into `change()`: `lockAccounts(db, me)` (401 if not active), compare, one `UPDATE ... SET ..., call_settings_revision = call_settings_revision + 1 ... RETURNING` only if the values differ; after commit `call_settings.updated` only when it went up |
| Settings GET (`:109-113`) | values + revision | none |
| Block, unfriend (T-027) | as today | none: the friendship and its resource are gone. A new friendship id restarts at 1 |

The body is parsed with `CallSettingsUpdate`. Any future path that changes consent rows or `warmed_up_at` on a live
friendship goes through the same helper. Suspension (T-025.3) changes no consent row; the resource answers 404.
DB tests port model checks 1-3, 5-7 and both mutants, plus spec acceptance 2.

## 6. Mobile ordering (slice 3, inside T-023 slice 2)

`ResourceSpec` gains `revision(state): number`. Rules (they replace client-sync.md section 2 rules 3 and 4; slice 3
rewrites that text):

- **R1 `offer`:** a GET reply, PUT reply or event is applied iff `confirmed` is null or its revision is higher.
- **R2 events:** always offered, even while detached (`resource.ts:128` returns early today: F-T-023-3). They never
  start a request.
- **R3 write settle:** success offers the reply and retires the sent generations (also when the reply is discarded:
  last-writer-wins). A refusal retires and sets a notice. An ambiguous failure sets `uncertain` and records the moment.
- **R4 uncertainty:** cleared only by a read sent after the latest ambiguous failure whose revision is >= the
  confirmed one (equal confirms). A lower-revision answer is re-read at once. A failed read backs off 1 s, doubling to
  30 s. A write that settles sends the owed read at once. At most one verification read is in flight.
- **R5 dispatch:** one write in flight. Pending entries go out as soon as nothing is in flight, never waiting for a
  read (`VERIFY_WAIT_MS`, `resource.ts:54`, removed). Equal entries are retired only at idle dispatch and never while
  uncertain.
- **R6 detached:** no new request without a pending entry (as today). An explicit `refresh()` (`resource.ts:112`)
  while detached and idle is deferred to `attach()` (F-T-023-101).
- **Removed:** `seq`/`appliedSeq`, `hints`/`hintCut`, `verifies`/`releasedSeq`, and the read-crossing check.
  `checking` now means `uncertain` only. A reply without `revision` is `invalid_response`; such an event is ignored.

**Findings.** F-T-023-3: the event is applied while detached and the older GET is discarded. F-T-023-5: the wait is
gone, so the OFF goes out at 0 ms. F-T-023-101: fixed by R6, not by revisions. F-T-018-303: the higher-revision OFF is
applied, and the echo and reply at the lower revision are discarded.

**Test changes.** Every fixture helper (`state`, `consent`, the resource `Settings`) gains a revision from a written
server history (one comment per test; a small fake server assigns them as in section 5). That alone changes no
assertion. Then exactly these change (`→` = replacement). r1 is the initial value; "event r3" is a higher revision
than the reply.

| File:line (`apps/mobile/__tests__/`) | Current → replacement | Why |
|---|---|---|
| `consentSync.test.ts:115-119` | server `(true,false)` → `(true,true)`; view note null/canCall false → "you can both call"/true; checking true → false; GETs 2 → 1; `:119-120` (answer to the verifying read) removed | event r3 applied (R1), reply r2 discarded; no read |
| `consentSync.test.ts:146` | server `state(false)` → `state(true,true)` (`:145` 3 GETs, `:147` checking true kept) | event applied; r1 read discarded, re-read (R4) |
| `consentSync.test.ts:164` | server `state(false)` → `state(true,true)` | same |
| `consentSync.test.ts:172-186` | title → "a higher-revision event is applied directly"; `:177` → `(true,true)`; `:178` → mutual note, canCall true; `:179` → false; `:182` removed; `:184` → `(true,true)`; `:185` → mutual | R1; no verifying read |
| `consentSyncD040Stronger.test.ts:48`, `:52` | server `state(false)`/`state(!ambiguous)` → `(true,true)`, view → mutual, checking → `ambiguous` | R1; the r1 read is discarded (R4). The ambiguous case still ends at `:56` unchanged; the other case has no read, so `:53-56` become "final `(true,true)`, checking false" |
| `consentSyncRound1.test.ts:129` | GETs 4 → 3 (+ server OFF) | the event starts no read (R2) |
| `clientSync.acceptance.test.ts:186-187` (A8) | `:186` kept (comment "lower revision"); `:187` GETs 2 → 1 | R1 |
| same, `:451-458` (F14a) | `:451` → `consent(true,true)`; `:452` → false; `:455` → 1; `:456` → `(true,true)`, checking false; `:457` → mutual; `:458` removed | R1 |
| same, `:475` (F14b) | server `consent(false)` → `consent(true,true)` | R1, R4 |
| same, `:491-493` (303 trace 1) | GETs 2 → 1; checking → false; `:493` removed | R1 |
| same, `:503-509` (303 trace 2) | `:503` GETs 2 → 1; `:505` removed; `:507` checking → false; `:508` 3 → 1; `:509` removed | R1, R2 |
| same, `:555`, `:560-561`, `:582-591` (R2 cases 1, 2, 6) | quotes of client-sync.md rules 3-4 and the D-040 lines → quotes of the rewritten rules and the new `consentSync.test.ts` lines | the doc and the M4 text change |
| `resource.test.ts:104-127` | title → "after an ambiguous write the pending write goes out at once; a read sent after the failure at >= revision clears it"; `:113` writes 1 → 2; `:114` timer removed; `:122`, `:126` reads 3 → 2; `:123` removed | R4, R5 (`VERIFY_WAIT_MS` removed) |
| delta probe `:38-39` (F-T-023-3) | checking → false; GETs 3 → 2 | R1, R2 |
| delta `:58` (F-T-023-5) | removed (no read exists); `:61` kept | R5 |
| delta `:68-75` | GETs 2/3/3 → 1; `:69`, `:72` removed; `:75` server → the burst's last event (ON) | R2 |
| delta `:88-89` | checking → false; GETs 2 → 1 | R1 |
| delta `:94-95` | event + failed hint read → flip, ambiguous PUT, failed verification read (the owed-read source); `:100`, `:102` kept | R4 |
| delta `:105-109` (F-T-023-101) | adapted with a revisioned initial state; `:109` GET count kept | R6 |
| delta `:116-121` | `:116` `gets[2]` → `gets[1]`; `:118` removed; `:121` 4 → 2 (+ server OFF) | R2 |
| delta `:129-135` (F-T-023-5) | `:129` puts `[false]` → `[]`; `:130`, `:132` removed; `:135` 3 → 1 | another session's OFF is applied; the equal OFF is retired at idle dispatch (R5) |
| delta `:160`, `:164`, `:167` (F-T-023-5) | puts `[true]` → `[true,false]` at 4999 ms; GETs 3 → 2; server off → on (checking true kept) | R5; R4 (read sent before the second failure) |

Unchanged and kept as they are (each still passes under R1-R6): `consentSync.test.ts:40-105, 124-133, 189-212`;
`consentSyncRound1.test.ts` 1-6, 5b, 9; `consentSyncD040Stronger.test.ts:56` (ambiguous case); `clientSync.acceptance`
A1, A2, A2b, A3h, A4c, F12 (both), F13a, F14b `:470-478` except `:475`, R2 cases 3-5; `resource.test.ts:38-102`;
`behaviour.test.ts:221-234`; delta `:42-48`, `:138-150`.

Invariants kept: final state equals the server's (F14b `:478`, `consentSync.test.ts:150, 168`, D040Stronger `:56`);
no lost reversal (`consentSync.test.ts:40-66`, F13a, A1, A2, A4c, resource `:38-74`, R2 cases 3-5); stale replies
discarded and an older revision never confirms (A3h, F12, A8 `:186`, 303 trace 1 `:495`); uncertain until an accepted
read (A2b, `consentSync.test.ts:91-105`, resource `:76-102`). The PUT assertion at delta `:129` does change. The
reviewer artifacts in `ship/` are not edited; the adapted copies live in the mobile tests and cite their probes.

## 7. Contract and rollout

Strict schemas are parsed on both ends and every PR head must be green, so `revision` lands as expand, migrate,
tighten. That is four PRs, each with one critical area, merged in this order:

1. **Slice 1, expand** (orchestrator, `packages/shared`). In `consent.ts`: `ResourceRevision = z.int().min(1)` (a
   safe integer); `CallConsentState` gains `revision: ResourceRevision.optional()` (both refines kept);
   `projectConsentState(..., warmedUp, revision?)` copies it through. New
   `CallSettingsUpdate = z.strictObject({ receiveCalls, quietHours })` (the PUT body) and
   `CallSettings = CallSettingsUpdate.extend({ revision: ResourceRevision.optional() })` (strict; reply and event). In
   `signaling.ts`: a `call_settings.updated` member `{ settings: CallSettings }`, added to `SERVER_EVENT_TYPES` with its
   delivery rule. Doc comments carry the rule, per-viewer scheme B ("carries no information beyond the value"), and
   that block and unfriend remove the resource. Tests: 1 and 2^53 - 1 accepted; 0, -1, 1.5, 2^53, `"1"`, `null` and
   `NaN` rejected; unknown keys rejected; `CallSettingsUpdate` rejects `revision`; event strictness and exhaustiveness.
2. **Slice 2, backend:** section 5. It adds `services/backend/test-fixtures/revision-replies.json` (a consent GET
   reply, a settings GET reply, and both events, all with `revision`), which its DB tests check against live replies.
3. **Slice 3 = T-023 slice 2, mobile, after slice 2 is on `main`:** section 6. Plus `client.ts`'s `setCallSettings`
   parses its body with `CallSettingsUpdate`, and a test parses slice 2's fixture through the mobile boundary. Guard:
   on a head without slice 2 that file is missing and CI is red, so the order cannot be inverted with CI green. No
   window remains: until slice 3 merges, the mobile app ignores `revision`.
4. **Slice 1b, tighten** (orchestrator, after slices 2 and 3): the fields become required, the `projectConsentState`
   parameter becomes required, and the "missing revision rejected" tests move here from spec acceptance 1. Its green
   head proves that every producer and consumer sends the field.

Rejected: making the field required at once with stacked PRs merged together (red heads, and the final PR spans three
critical areas). The toggle and Settings UI stay parked until T-023 slice 4 (D-053).

## 8. Known limits

- **Lost reversal after an ambiguous write.** r1 OFF; the PUT ON times out on the client before it reaches the server.
  The user flips OFF; the OFF is a no-op (reply r1, equal, discarded, entry retired). Then the ON commits (r2) and its
  event applies. The server ends ON although the user's last intent was OFF, and the app shows ON. This loses the
  reversal, not only freshness. It is not a regression: today an early verification read can retire the OFF the same
  way. Closing it needs contract need 1 (an idempotency key, or per-key request ordering) or T-014.
- A database restore that lowers served revisions makes live clients discard values until the session scope reopens
  (revisions are kept in memory only).

## 9. Open questions for the orchestrator

O1 closed (the orchestrator keeps this path). O2: slice 1b and the moved "missing revision" test go into the slice
briefs. O3: merge order 1 → 2 → 3 → 1b, enforced by slice 2's fixture. O4: under B, the slice 2 brief restates spec
acceptance 2 as "a changed projection is one above the served revision".

## Questions for the human

**H1. Which existing app tests may change when consent switches from "events are hints" to revision ordering?**
Today a live consent event is only a hint: the app keeps the old value, shows "checking", and re-reads the server.
D-040 approved tests that assert exactly that. With a revision on every reply and event, a newer event is applied at
once and needs no read, so these assertions in `apps/mobile/__tests__/` must change:
- `consentSync.test.ts` lines 115-119, 146, 164 and 172-186;
- `consentSyncD040Stronger.test.ts` lines 48, 52 and 53-56 (non-ambiguous case);
- `consentSyncRound1.test.ts` line 129;
- `clientSync.acceptance.test.ts` lines 187, 451-458, 475, 491-493, 503-509, and the document-quote checks at 555,
  560-561, 582-591;
- `resource.test.ts` lines 104-127 (the 5-second wait it tests is removed);
- in the reviewer's T-023 probes (re-committed as tests): lines 38-39, 58, 68-75, 88-89, 94-95, 116-121, 129-135, 160,
  164 and 167. One of them is a sent-request assertion: in the probe at line 129, the app no longer sends a disable
  that another session already applied (`[false]` becomes `[]`).

Kept unchanged: the final state equals the server's; no reversal is lost; stale replies are discarded; an older
revision never confirms; the app stays "checking" after a lost write until a read answers. Options:
(a) replace exactly the listed assertions with the revision outcome and keep every other assertion (recommended);
(b) keep them, which means no revision ordering for consent events (the hint rules and their review cycles stay).

**H2. How private must the consent revision be?** Each person's consent view gets a revision number so the app can
order updates. With a simple counter that goes up whenever your view changes:
- (1) if your toggle is on and your friend turns theirs on and off while you are offline, your next read shows the
  number up by 2 with nothing changed: you learn a brief "both on" period happened;
- (2) if your friend silently turns theirs off and back on, the ordinary "both on again" update arrives with the
  number up by 2: you learn of the silent turn-off without looking;
- (3) repeated cycles can be counted (+2 each);
- (4) while your toggle is on you already see the friend's current toggle by design; the counter adds the history
  between your looks. While your toggle is off it adds nothing.

A "served watermark" removes (1)-(3): the number goes up only relative to what you were last shown and rolls back
when the value returns. It costs 4 columns instead of 2, a small write on the first read after a change, and one extra
short database step per "both on" notification. (1) can reappear only when a notification is lost after being
recorded. Options:
(a) simple counter; accept (1)-(3) and document them in the contract;
(b) served watermark (recommended);
(c) no revision for consent at all, keeping today's hint rules for consent (settings still get one).
