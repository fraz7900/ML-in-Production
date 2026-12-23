# Per-resource revision for call settings and consent (T-026 Step 0)

Status: Design accepted pending orchestrator acceptance; H1 = D-092 (a), H2 = D-093 (b). Design note, no code. Branch base dd3e87c. Code is cited on `origin/main`
c4e3aea (its `projects/yaarian` equals b6f9903, where T-023 slice 1 landed). Sources: `tasks/T-026.md`, D-039, D-040,
D-053, D-054, D-061, D-080, F-T-018-303, F-T-023-3/5/101, F-T-026-1..7 (`ship/reviews/T-026.1.json`),
`apps/mobile/docs/client-sync.md`, `services/backend/docs/finish-on-ineligibility.md` §3 (T-025 lock order).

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
   receives the value it already shows, at r+2: the gap reveals the silent revoke.
3. *Countable:* each hidden cycle adds 2; k cycles give +2k.
4. *What V may know anyway:* while V's own toggle is on, `mutual` equals F's current toggle by design, so V learns F's
   current toggle on every read (and a withdrawal during a call ends it as a normal hang-up, D-054 kept by D-080).
   Scheme A adds F's toggle history between V's observations. While V's toggle is off, V's projection does not depend
   on F: no bump, nothing learned.
5. *What V learns today, with no revision:* every enable by F that makes consent mutual sends V that event (if V has a
   socket and consent is still mutual at send, `delivery.ts:282-289`) and a `consent.mutual` push (if still mutual when
   the push is sent, `consent/routes.ts:102-103`, `delivery.ts:184-198`). Their arrival alone already tells V of each
   delivered re-enable, and so of the silent revoke before it. Facts 1-3 add the cycles whose event and push were not
   delivered (F revoked first; V without socket and push) and an exact count. This arrival channel is pre-existing and
   the same under both schemes (O5).

Scheme A is simple (two columns, a bump in each write), but facts 1-3 break the spec constraint ("no revision reveals
another account's activity") and the intent of "revoking is silent".

**Update (D-106).** The [receipt-confirmed watermark design](revision-design-addendum-watermark.md)
supersedes mark-on-send below and the corresponding consent rules in §§3, 5–7. Consent replies and events
offer a projection without a revision. Only REST confirmation assigns its revision. D-093's privacy goal
stands. D-111 records D-108(a) approval of exactly the addendum's mobile consent test list. Mobile
consent work waits for PR #80 to merge or its interface to freeze. The D-053 toggle gate remains.

**Scheme B (decided, D-093): served watermark.** Per viewer store `served_rev` and `served_value`, the last pair marked
as sent. The current revision is derived, never stored: `rev = served_rev` if the current value equals
`served_value`, else `served_rev + 1`. Marking (`served := (rev, value)`) commits before the pair is sent:

- GET and PUT replies and own-session events (the PUT's own event and the warm-up events to both sides) are marked
  in the write's transaction. `change()` commits before the reply and dispatches events after commit
  (`delivery.ts:220-225`).
- A friend event (consent became mutual) is NOT marked at commit. Its queued job first checks that V has a subscribed
  socket on this instance (`delivery.subscribe`, `delivery.ts:302`; M1 runs one instance); if not, it is dropped
  unmarked (V's resync on reconnect reads the current pair). Otherwise it runs its own transaction
  (`lockActiveFriendship`, as `authorize` does): if consent is still mutual AND the current pair equals the event's
  pair, mark and commit, then call `delivery.event` as today; otherwise drop it. Marking cannot happen inside
  `authorize`: the per-socket send runs inside that transaction before it commits (`delivery.ts:276-294`). Without the
  socket check an offline V would be marked for every enable and fact 1 would return.

*Proof.* (i) `served_rev` never decreases. A pair is marked only when it is current, and the current revision is
`served_rev` or `served_rev + 1`. (ii) Every pair that is sent was marked before it was sent, so sent revisions follow
mark order. A delayed older pair has a lower revision and is discarded by the client. (iii) Uniqueness: once (k, X) is
marked, `served_rev >= k` from then on. A later current pair has revision k only if `served_rev = k`, and then its value
equals `served_value`, which is X. Re-marking at k therefore needs the value X. (iv) No information: apart from delayed
older pairs, every sent revision is `top_rev` or `top_rev + 1` (where `top` is the highest pair V was sent earlier),
depending only on whether the value differs. It is a function of V's own earlier pairs and the current value.

Facts 1-3 vanish except in the over-mark race below: hidden cycles roll back to the served pair, so V sees +0 with an
unchanged value, exactly as without revisions; fact 5 stays as today. Both steps are necessary: in the model
(below), sending a friend event without marking, or marking a stale pair, breaks uniqueness and leaves the client
holding a wrong value.

*Cost of B over A:* 4 columns instead of 2; a conditional `UPDATE` of the served columns on the first consent GET
after a change; one extra short transaction (both account locks, no RPC) per friend mutual event. Every mark runs under
both account locks, which consent GET/PUT already hold (`friends.ts:59-77`), so the friendship row is still locked only
by their holders: no new lock order and a negligible T-019/T-025 lock budget addition. Delivery stays best effort: a
friend event lost before its mark (no socket, queue drop, restart) stays hidden. One not sent after its mark is
over-marked: safe for ordering, and the only case where fact 1 reappears. The main trigger is F (or V) turning consent
off between the mark's commit and the send-time `authorize` (`delivery.ts:282-289`), which then refuses; today V gets
neither that event nor the push in this race. A socket closing, a full buffer or a restart in that window does the
same. The window is short (mark commit until `authorize` gets the locks; longer under queue load). Marks are per
account, so one of V's sessions can see a jump for a pair another of its sessions was shown. Spec acceptance 2's
"bumps exactly once per changed projection" becomes "one above the served revision" (O4).

**Decision: B (D-093).** Outside that race its revision carries no information (model check 6, which makes mark and send
one step and so cannot show the race), the mobile side is identical to A, and the extra cost is bounded and
lock-neutral. The human decided B (H2, D-093).

**Model** (scratch copies, results in the PR body). The reviewer's model run as is (it models A): checks 1-4 FAIL.
The adapted copy for B: checks 1-3 PASS. Round-1 checks 2-3 asserted a jump of exactly 1; B gives 0, which is
stronger, and the copy asserts 0. Check 4 (`puts` `[]`) PASSES as the correct outcome (H1). Random-schedule checks 5-7
(monotonic, unique, zero information, client converges; 2000 seeds; mark and send are one step there, so the
over-mark race is outside them) PASS. Two mutants (send before mark; mark a stale
pair) fail checks 5-7. A third copy adds check 1b (the friend job runs while V has no socket): gap 0 with the socket
check, gap 2 (fact 1) without it.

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
| Block, unfriend (T-027, D-061) | as today | none: the friendship and its resource are gone (404). A new friendship id restarts at 1 |

The body is parsed with `CallSettingsUpdate`. Any future path that changes consent rows or `warmed_up_at` on a live
friendship goes through the same helper. Suspension (T-025.3) changes no consent row; the resource answers 404.
DB tests port model checks 1, 1b, 2-3, 5-7 and the three mutants, plus spec acceptance 2.

## 6. Mobile ordering (slice 3, its own PR cut from main after PR #59 and slice 2 merge)

T-023 slice 2 is PR #59 (session scope, head fb77f01, accepted under D-083, not yet merged); it has no revision work.
Slice 3 is a separate PR cut from `main` once PR #59 and slice 2 have merged; T-023 slices 3-4 build on it. Mobile
code and the tests PR #59 adds or shifts are cited at fb77f01; if PR #59 changes before it merges, the slice 3 brief
re-checks those lines. `ResourceSpec` gains `revision(state): number`. Rules (they replace client-sync.md section 2
rules 3 and 4; slice 3 rewrites that text):

- **R1 `offer`:** a GET reply, PUT reply or event is applied iff `confirmed` is null or its revision is higher.
- **R2 events:** offered even while detached (`resource.ts:162` at fb77f01 returns early: F-T-023-3), but ignored
  once the scope is finishing or closed (`:161`, PR #59's sign-out drain, kept). They never start a request.
- **R3 write settle:** success offers the reply and retires the sent generations (also when the reply is discarded:
  last-writer-wins). A refusal retires and sets a notice. An ambiguous failure sets `uncertain` and records the moment.
- **R4 uncertainty:** cleared only by a read sent after the latest ambiguous failure whose revision is >= the
  confirmed one (equal confirms). A lower-revision answer is re-read at once. A failed read backs off 1 s, doubling to
  30 s. A write that settles sends the owed read at once. At most one verification read is in flight. An explicit
  `refresh()` on an open, non-finishing resource always sends its own read, as today (`resource.ts:115-117`).
- **R5 dispatch:** one write in flight. Pending entries go out as soon as nothing is in flight, never waiting for a
  read (`VERIFY_WAIT_MS`, `resource.ts:54`, removed). Equal entries are retired only at idle dispatch and never while
  uncertain.
- **R6 detached:** no new request without a pending entry (as today). An explicit `refresh()` (`resource.ts:115`)
  while detached and idle is deferred to `attach()` (F-T-023-101).
- **Removed:** `seq`/`appliedSeq`, `hints`/`hintCut`, `verifies`/`releasedSeq`, and the read-crossing check.
  `checking` now means `uncertain` only. A reply without `revision` is `invalid_response`; such an event is ignored.

**Findings.** F-T-023-3: the event is applied while detached and the older GET is discarded. F-T-023-5: the wait is
gone, so the OFF goes out at 0 ms. F-T-023-101: fixed by R6, not by revisions. F-T-018-303: the higher-revision OFF is
applied, and the echo and reply at the lower revision are discarded.

**Test changes.** Every fixture helper (`state`, `consent`, `consentState` in `test-support/scopeHarness.ts`, the
resource `Settings`) gains a revision from a written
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
| `clientSync.acceptance.test.ts:188-189` (A8; PR #59 shifts this file, lines at fb77f01) | `:188` kept (comment "lower revision"); `:189` GETs 2 → 1 | R1 |
| same, `:621-628` (F14a) | `:621` → `consent(true,true)`; `:622` → false; `:625` → 1; `:626` → `(true,true)`, checking false; `:627` → mutual; `:628` removed | R1 |
| same, `:645` (F14b) | server `consent(false)` → `consent(true,true)` | R1, R4 |
| same, `:661-663` (303 trace 1) | GETs 2 → 1; checking → false; `:663` removed | R1 |
| same, `:673-679` (303 trace 2) | `:673` GETs 2 → 1; `:675` removed; `:677` checking → false; `:678` 3 → 1; `:679` removed | R1, R2 |
| same, `:725`, `:730-731`, `:752-761` (R2 cases 1, 2, 6) | quotes of client-sync.md rules 3-4 and the D-040 lines → quotes of the rewritten rules and the new `consentSync.test.ts` lines | the doc and the M4 text change |
| `sessionScope.test.ts:90-106` (test 8, PR #59) | title → "... applies a consent.updated event"; `:104` GETs 2 → 1; `:105` → `{ checking: false, server: (true,true) }` (`:101` kept) | event r3 applied while detached (R2), reply r2 discarded; attach owes no read |
| `s2AstraGuards.test.ts:13-23` (307, PR #59) | title "held hint" → "applied event"; `:23` checking true → false (`:28-29` kept: the 401 still closes the scope before the OFF is sent) | R1; nothing uncertain |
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
A1, A2, A2b, A3h, A4c, A5d-A6d (`:302-573`), F12 (both), F13a, F14b `:640-648` except `:645`, R2 cases 3-5;
`resource.test.ts:38-102`; `behaviour.test.ts:213-236`; delta `:42-48`, `:138-150`. From PR #59 (fb77f01): the
finish()/close() event tests `s2R2Opus.test.ts:67-85`, `s2Fix1Guards.test.ts:62-72`, `sessionScope.test.ts:108-118`
(kept by R2's finishing/closed exception), `sessionScope.test.ts` 9 (`:122-141`), and the scope, storage and UI files
(`s2AstraScope`, `s2AstraStorage`, `s2AstraUi`, `s2R3Astra`, `cleanupRecord`), which use no event. The settings
tests (`callSettingsWriter`, `quietHoursSync`, `quietResync`, `apiClient`) change fixtures only (a revision on each
fake settings reply); their assertions concern write content and run order, which R1-R6 do not touch.

Invariants kept: final state equals the server's (F14b `:648`, `consentSync.test.ts:150, 168`, D040Stronger `:56`);
no lost reversal (`consentSync.test.ts:40-66`, F13a, A1, A2, A4c, resource `:38-74`, R2 cases 3-5, sessionScope 9);
the sign-out drain takes no events (s2R2Opus, s2Fix1Guards); stale replies discarded and an older revision never
confirms (A3h, F12, A8 `:188`, 303 trace 1 `:665`); uncertain until an accepted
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
3. **Slice 3, mobile, its own PR after PR #59 (T-023 slice 2) and slice 2 are on `main`:** section 6. Plus
   `client.ts`'s `setCallSettings` parses its body with `CallSettingsUpdate`, and a test parses slice 2's fixture
   through the mobile boundary. Guard: on a head without slice 2 that file is missing and CI is red, so the order
   cannot be inverted with CI green. No window remains: until slice 3 merges, the mobile app ignores `revision`.
   **Rename (T-028 fix pass, D-103, F-T-028-502):** to keep the settings PUT strict before slices 2 and 3,
   `CallSettings` stays the revision-free PUT shape (same as `CallSettingsUpdate`) and the reply and event shape with
   `revision` is named `CallSettingsState`. A small mobile PR moves the app's settings reply parsing to
   `CallSettingsState` (and its PUT body to `CallSettingsUpdate`) after slice 1 and before slice 2; slices 2, 3 and
   1b use these names.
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
acceptance 2 as "a changed projection is one above the served revision". O5 (pre-existing, backlog): fact 5. Under B
the friend job could skip the event and push when V's served pair already equals the new pair; that changes the push.

## Questions for the human

**H1. Which existing app tests may change when call consent switches from "events are hints" to revision ordering?**
Answered: (a), human decision D-092.
Facts. Today a live consent event is only a hint: the app keeps the old value, shows "checking" and re-reads the
server; D-040 approved tests that assert exactly that, and a 5-second wait holds a pending write while a check read is
owed. D-053 started the per-resource revision so the remaining consent work builds on revision ordering instead of more
hint rules, and made three reviewer probes (F-T-023-3, F-T-023-5, F-T-023-101) mandatory before the consent toggle
returns. The app change lands as its own PR after the session-scope work (T-023 slice 2, PR #59, head fb77f01,
accepted, not yet merged), so the list is taken from the code that PR leaves; PR #59's sign-out drain keeps ignoring
events. With a revision on every reply and event, a newer event is applied at once, an older one is discarded, no
check read is needed and the 5-second wait goes. Under those rules these assertions change, and nothing else (every
replacement is in section 6 of `projects/yaarian/docs/revision-design.md`; line numbers at fb77f01, re-checked if
PR #59 changes before it merges); paths are under `projects/yaarian/apps/mobile/__tests__/`:
- `consentSync.test.ts` lines 115-120, 146, 164 and 172-186;
- `consentSyncD040Stronger.test.ts` lines 48 and 52 (both cases) and 53-56 (non-ambiguous case only);
- `consentSyncRound1.test.ts` line 129 (4 reads become 3);
- `clientSync.acceptance.test.ts` lines 189 (A8: 2 reads become 1), 621-628, 645, 661-663, 673-679, and the checks
  that quote the sync design document (725, 730-731, 752-761);
- from PR #59: `sessionScope.test.ts` lines 104-105 (test 8: an event received with no screen open is applied, so
  reopening sends no read and shows "both on", not "checking") and `s2AstraGuards.test.ts` line 23 (not "checking"
  after an event);
- `resource.test.ts` lines 104-127 (the whole test of the 5-second wait, rewritten for "the pending write goes out at
  once");
- the T-023 reviewer probes (`ship/reports/review-artifacts/T-023/s1-r2-astra/delta.test.ts`, committed as app tests):
  lines 38-39, 58, 68-75, 88-89, 94-95, 105-109 (a revisioned start; its read count is kept), 116-121, 129-135, 160,
  164 and 167. Two of them change a sent-request assertion: at line 129 the app no longer sends a disable that
  another session already applied (`[false]` becomes `[]`); at 160 the second write goes out at once (`[true]` becomes
  `[true,false]` before 5 s).

Unchanged, and still asserted by kept tests: the final state equals the server's; no user reversal is lost; stale
replies are discarded; an older revision never confirms; after a lost write the app shows "checking" until a read sent
after the failure answers; the sign-out drain takes no events and starts no read. The three mandatory probes keep
guarding their defects with new expected values: a change delivered while the screen is detached is applied, not
lost; a disable is sent at once; a detached idle screen starts no request.

Options:
(a) Decided (D-092): replace exactly the listed assertions with the revision outcome, keep every other assertion, and
    count the adapted F-T-023-3/5/101 probes as the tests D-053 made mandatory.
(b) Keep every listed assertion. Then consent events stay hints (no revision ordering for consent), which reverses
    D-053's direction, and F-T-023-3 and 5 must still be fixed with more hint rules.

**H2. How private must the consent revision number be?**
Answered: (b), human decision D-093.
Facts. Each person's view of call consent with one friend
(my toggle, "both on", warmed up) will carry a revision number so the app can order updates. Take a viewer V and a
friend F. With a simple counter that goes up by 1 whenever V's view changes:
- (1) V's toggle on, V offline; F turns theirs on, then off. V's next read shows the number up by 2 with nothing
  changed: V learns that a brief "both on" period happened.
- (2) V's toggle on, both on, V up to date. F silently turns theirs off, then on again. The ordinary "both on" update
  reaches V with the number up by 2 and the same value: V learns of the silent turn-off without looking.
- (3) Cycles can be counted: k hidden off/on cycles add 2k.
- (4) What V sees anyway, by design: while V's toggle is on, V sees F's current toggle ("both on" or not), and a
  withdrawal during a call shows as a normal hang-up (D-054, kept by D-080). While V's toggle is off, nothing about F
  reaches V, and no counter moves.
- (5) What V gets today without any number: every time F's turn-on makes it "both on", V gets a live update (if
  connected) and a "both on" push notification, unless F turned it off again before they were sent. So a delivered
  notification already tells V of a re-enable and therefore of the silent turn-off before it. The counter's extra
  leak is the cycles whose notifications were not delivered, and an exact count. This channel is the same under
  every option below; changing it would change the push and is a separate later question.
The task spec requires that no revision reveals another account's activity; the simple counter breaks that through
(1)-(3).

The alternative, a "served watermark": per viewer, the server stores the last number and value it showed. The number
goes up by 1 only when the value differs from what V was last shown, and falls back to it when the value returns. Cost
over the counter: 4 database columns instead of 2; a small write on the first read after a change; and for each "both
on" live update, one extra short database step under locks the server already takes (no new lock order), taken only if
V has a live connection. Residual: the server records the "both on" update as shown just before sending it. If F (or
V) turns consent off in the moment between recording and sending, the update is not sent, but V's number has already
moved, so V's next read can show (1) for that one cycle; a connection dropping in that moment does the same. Outside that
short race it reveals nothing beyond the value (model-checked on random schedules that do not include the race). The
app-side work is the same for both.

Options:
(a) Simple counter: accept (1)-(3) and document them in the contract comment.
(b) Decided (D-093): served watermark. Apart from that race it meets the spec's privacy rule; its extra cost is small.
(c) No revision for consent: consent keeps today's hint rules (call settings still get a revision), contrary to
    D-053's direction.
