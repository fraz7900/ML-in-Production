# Per-resource revision for call settings and consent (T-026 Step 0)

Status: design note, no code. Base: `origin/main` b6f9903 (T-023 slice 1 merged). Sources: `tasks/T-026.md`, D-039,
D-040, D-053, F-T-018-303 (`ship/reviews/T-018.3.json`), F-T-023-3/5/101 (`ship/reviews/T-023.2.json`, probes
`ship/reports/review-artifacts/T-023/s1-r2-astra/delta.test.ts`), `apps/mobile/docs/client-sync.md`,
`services/backend/docs/finish-on-ineligibility.md` §3 (T-025 lock order).

**The rule.** A server value of a resource carries `revision`, an integer >= 1. For one resource and one viewer,
revisions only grow, and one revision names exactly one value. A client applies a value whose revision is higher than
its confirmed one, and discards a value whose revision is equal or lower, whatever its source (GET reply, PUT reply,
event). No hint, no verifying read.

## 1. Granularity: per viewer (recommended)

- **Consent:** one revision per (friendship, viewer). It is bumped exactly when that viewer's projection
  (`mine`, `mutual`, `warmedUp`) changes. A shared per-friendship counter is rejected: it would move when the friend
  toggles while the viewer is off, so a viewer polling GET would see the friend's non-mutual toggle (PROJECT.md:
  "never see the friend's toggle unless both are on").
- **Call settings:** one revision per account (settings are visible only to the account itself).
- **What a revision discloses:** how many times the viewer's own projection changed between two observations. Every
  such change is one the viewer may observe (it could poll). It never moves on the friend's non-mutual toggles, and it
  is per account, not per session or device. Residual: the friend enables and quickly disables while the viewer is on;
  the friend's mutual event is dropped by its delivery check, but the viewer's next read shows the revision up by 2
  with `mutual: false`, so it learns that a brief mutual period happened. The only alternative (not bumping the
  viewer on the friend's revoke) breaks the rule (same revision, different value) and would leave "you can both call"
  showing. See H2.
- **Keys:** a new friendship has a new `friendshipId`, so after block or unfriend and re-friending the resource starts
  again at 1. A client never compares revisions across resources.

## 2. Storage, bump and lock order

- **Columns, not a table.** Migration (next free number on `main` when slice 2 starts; T-019 already holds
  `010_room_generation.sql` on its branch, so renumber before merge if needed):
  `friendships.consent_revision_a`, `friendships.consent_revision_b` (the revision of `account_a` and `account_b`) and
  `accounts.call_settings_revision`, each `integer NOT NULL DEFAULT 1 CHECK (... >= 1)`. Existing and new rows start at 1
  with no change to friendship creation. Not on `consents`: that row is deleted on disable, which would reset the
  counter. `integer` keeps node-pg returning numbers (a `bigint` comes back as a string); the maximum is far beyond
  reach, and a bump past it fails the write instead of wrapping.
- **Bump in the same transaction as the write, only when the projection changes.** Consent: under the existing locks,
  compute both sides' projections before and after the write; add 1 to each side whose projection changed, in one
  `UPDATE friendships ... RETURNING` (one helper in `consent/`). Call settings: the existing single `UPDATE accounts`
  adds `+ CASE WHEN (receive_calls, quiet_hours) IS DISTINCT FROM ($2, $3) THEN 1 ELSE 0 END` and returns the
  revision. A repeated identical PUT does not bump.
- **No read path bumps.** GET call-settings is one `SELECT` of the values and the revision. GET call-consent may run
  `warmUp`, which is a write and bumps (section 5); otherwise it only reads.
- **Lock order (T-025 §3, unchanged): accounts → friendship, consent and block rows → call row → cleanup rows.** Every
  writer of a consent projection already holds both account locks before it touches the friendship row
  (`lockFriendship`/`lockActiveFriendship` for consent GET/PUT and chat, `lockCall` or `lockAccounts` for calls, rooms
  and `warmEligibleFriendships`). So the friendship row lock is never contended: the bump adds no wait and does not
  change the T-019/T-025 lock budget. In `warmUp` the bump rides in the existing `UPDATE friendships SET warmed_up_at`
  (no new lock). In the consent PUT it is placed before T-025.2's call-row lock. The settings PUT takes the same
  account-row lock it takes today.
- **Consistency:** the returned revision and value are read in the same transaction after the last write, under the
  account locks (consent) or from the same `UPDATE ... RETURNING` / `SELECT` (settings).

## 3. Events: add `call_settings.updated` now (recommended)

- `consent.updated` carries the recipient's own projection with the recipient's own revision.
- Add `call_settings.updated { settings: CallSettings }` to the account's own sessions only, when a settings PUT bumped
  the revision. Reasons: contract changes are the expensive step (orchestrator-owned, two CRITICAL reviews), and this
  is one union member in the same PR; with revisions the event is applied directly, so T-023 slice 4's settings
  resource gets the same rule as consent; no other account is involved, so there is no privacy cost. Delivery stays
  best effort (M1 delivery model); refresh on reconnect and foreground still covers a dropped event.

## 4. Conditional writes: not needed now (out of scope, later T-014)

Revisions fix ordering on the client; they do not need `If-Match`. Consent is one absolute boolean, so a conditional
write adds nothing over last-writer-wins. Settings stay last-writer-wins across devices (accepted M1 limitation):
`CallSettingsWriter` builds the body from a fresh GET, so a concurrent change between that GET and the PUT is
overwritten as today. Request bodies do NOT carry `revision` (strict: a body with it is rejected), so T-014 can later
add `If-Match: <revision>` (412 → re-read and re-merge) as a header without a body change.

## 5. Backend rules (slice 2)

| Write | Bumps (same transaction) | Reply | Events |
|---|---|---|---|
| Consent PUT | me if `mine` changed; the friend if `mutual` changed (friend on and my toggle changed) | my projection + my revision | `consent.updated` to my sessions on every PUT (unchanged; a no-op PUT sends the unchanged revision). To the friend only when it made consent mutual (unchanged `authorize`), with the friend's revision. A revoke bumps the friend silently, no event |
| `warmUp` (from GET or PUT consent, chat, calls, rooms, the warm-up loop) | both sides, in the `warmed_up_at` UPDATE | a GET or PUT that warmed returns the bumped revision | each side gets its own projection and revision (unchanged rule) |
| Settings PUT | the account, if the values changed | values + revision | `call_settings.updated` to own sessions if bumped |
| Consent GET, settings GET | never (except a warm-up inside the consent GET) | stored value + revision | none |
| Block, unfriend (T-027) | none: the friendship and its resource are gone | as today | as today |

Body parsing switches to `CallSettingsUpdate`. Any future path that inserts or deletes consent rows or sets
`warmed_up_at` on a live friendship must use the bump helper. Suspension (T-025.3) changes no consent row; the
resource answers 404 while the friend is inactive, so no bump. DB tests (spec acceptance 2) also pin the rule
"one revision names one value": two reads with equal revisions return equal values.

## 6. Mobile ordering (slice 3, inside T-023 slice 2)

`ResourceSpec` gains `revision(state: S): number`. One entry point `offer(state)` serves GET replies, PUT replies and
events: apply if `confirmed` is null or the revision is higher, else discard.

- **Removed:** `seq`/`appliedSeq`, `hints`/`hintCut`, `verifies`/`releasedSeq`, `VERIFY_WAIT_MS` and the "a read
  never crosses a write" check (client-sync.md section 2 rules 3 and 4). A read that started during a write and
  returns the pre-write value has a lower revision than the write reply, so it is discarded anyway.
- **Kept:** per-field intents with generations, one write in flight, retire by generation (a success whose reply is
  discarded still retires its entries: another session's newer value won, last-writer-wins), retire-equal only at
  idle dispatch and never while uncertain (rule 5), refusals, detach, backoff, notices.
- **Uncertain** (section 4) is the only reason left for a verifying read. It resolves on a read sent after the
  ambiguous failure whose revision is >= the confirmed one (equal confirms). Pending entries are still sent at once.
  `checking` = uncertain only. A higher-revision event while uncertain is applied, but does not resolve it.
- **Detached:** `receive` always offers the event (intake costs no request). Requests while detached only come from
  pending entries, the write in flight and an owed uncertainty read; an explicit `refresh()` while detached and idle
  is deferred to `attach()` (one read then).
- A reply or event without `revision` is treated as malformed (`invalid_response`; an event is ignored) until the
  tighten PR makes the shared schema reject it.

**Findings.** Probe states get revisions from a written server history (one comment per test, built by a small fake
server that assigns revisions by the section 5 rules, so a test cannot pick convenient numbers).

- **F-T-023-3** (detached reads discard delivered changes; OFF erased): history r1 OFF, r2 ON mutual, r3 OFF. The
  event r3 is applied while detached, and the older GET (r2) is discarded, so attach shows OFF and "you can both call"
  is never shown. Second trace: the queued OFF is sent right after the ambiguous ON (section 4), so `puts` ends
  `[true, false]`.
- **F-T-023-5** (verification restarts the 5 s disable deadline): there is no deadline and no hint verification, so
  the disable is sent as soon as nothing is in flight (at 0 ms, not 5000 ms). Repeated events cannot starve it.
- **F-T-023-101** (idle detached resource issues a GET): fixed by the detach rule above, not by revisions. The probe
  passes verbatim.
- **F-T-018-303:** r1 OFF, my enable r2 ON mutual (reply delayed), another session's disable r3 OFF. The event r3 is
  applied, and the echo r2 and the reply r2 are discarded. Final OFF, no GET. The second trace (ON then OFF events
  around a GET) ends at the highest revision whatever the GET returns.

**Adapting existing tests (needs H1).** Assertions that encode "events are hints" (server unchanged after a
higher-revision event, `checking` held for an event, a verifying GET after an event, a 5 s wait) are replaced with the
revision outcome. Assertions about invariants stay verbatim: final state, PUTs sent and their order, no lost reversal,
stale replies discarded, no request while detached and idle. A probe whose only request came from hint verification
(e.g. "detaching retains live retry") is re-expressed with an ambiguous write as the source of the owed read and keeps
its timing assertions. This affects the D-040 lines in `consentSync.test.ts` (the event between request and reply
applies directly again, as the original T-010.4 M4 assertion said; the event during the reconcile read applies at
once) and the F-T-018-303/F14 cases in `clientSync.acceptance.test.ts`. The reviewer artifacts in `ship/` are not
edited; the adapted copies live in the mobile tests, each citing its probe.

## 7. Contract and rollout

Strict schemas are parsed on both ends, and every PR head must be green, so a required field cannot land in one
shared-only PR (backend replies would fail to parse and typecheck would break). Recommended: **expand, migrate,
tighten**, four PRs, each with one critical area:

1. **T-026 slice 1, expand** (orchestrator, `packages/shared` only). `consent.ts`:
   `ResourceRevision = z.int().min(1)` (`z.int()` is a safe integer); `CallConsentState` gains
   `revision: ResourceRevision.optional()` (both refines kept); `projectConsentState(..., warmedUp, revision?)` copies
   it through; new `CallSettingsUpdate = z.strictObject({ receiveCalls, quietHours })` (the PUT body);
   `CallSettings = CallSettingsUpdate.extend({ revision: ResourceRevision.optional() })`, still strict (reply and
   event). `signaling.ts`: `z.strictObject({ ...envelope, type: z.literal("call_settings.updated"), settings: CallSettings })`,
   added to `SERVER_EVENT_TYPES`, with its delivery rule. Doc comments state the rule above, per-viewer bumping, the
   privacy constraint, and that block and unfriend remove the resource (no bump). Tests: 1 and 2^53 - 1 accepted; 0,
   -1, 1.5, 2^53, `"1"`, `null`, `NaN` rejected; unknown keys rejected; `CallSettingsUpdate` rejects `revision`;
   `projectConsentState` carries it; event strictness and exhaustiveness. Backend and mobile compile and pass unchanged.
2. **T-026 slice 2, backend** (stacked on 1): section 5. Every reply and event carries `revision` (asserted in DB tests).
3. **T-026 slice 3 = T-023 slice 2, mobile** (after 1; in parallel with 2, since CI uses fakes): section 6, plus
   `setCallSettings` parses its body with `CallSettingsUpdate`, and every typed `CallSettings`/`CallConsentState`
   literal in mobile tests gets a revision.
4. **T-026 slice 1b, tighten** (orchestrator, shared only, after 2 and 3 are merged): drop `.optional()` on both
   fields, make the `projectConsentState` parameter required, and add the "missing revision rejected" tests (moved here
   from spec acceptance 1). Green at its head proves every producer and consumer sends the field. Small; the same two
   CRITICAL reviews.

Rejected: required at once with stacked PRs merged together. Its first two heads are red, and the final PR to `main`
spans three critical areas. In the window between 1 and 4 the toggle and Settings UI stay parked (D-053), so no user
sees a partial state.

**Known limits.** A database restore that lowers revisions would make live clients discard values until the session
scope reopens (the client keeps revisions in memory only). An ambiguous write that commits after its verifying read is
caught only by its event (best effort) or the next refresh, as today (closing this is contract need 1 or T-014).

## 8. Open questions

For the human (proposed `D-NNN (PENDING)` entries; numbered, each stands alone):

- **H1.** Revision ordering applies a newer event at once, which contradicts the hint-only assertions approved in
  D-040 (`consentSync.test.ts`: "event between request and reply", "event during the reconcile read") and the
  hint-specific expectations of F-T-018-303, F14 and the T-023 delta probes. (a, recommended) Replace only those
  hint-specific assertions with the revision outcome, keeping every invariant assertion (section 6). (b) Keep them,
  which keeps the hint rules and defeats D-053.
- **H2.** Per-viewer revisions can show a viewer that a brief mutual period happened which it did not see (the friend
  enabled and disabled while the viewer was on; the revision rose by 2 with `mutual: false`). The viewer was entitled
  to see that period, and nothing about a non-mutual toggle is shown. (a, recommended) Accept and document in the
  contract. (b) Pause T-026 for another design; no alternative found keeps ordering correct.

For the orchestrator:

- **O1.** Path: the spec names `services/backend/docs/resource-revision.md`; the Step 0 brief names this file. Keep
  one; this note spans contract, backend and mobile.
- **O2.** The rollout adds slice 1b (tighten) and moves "missing revision rejected" there. Record that in the slice
  briefs (the spec allows "another order").
- **O3.** Slice 3 lands in T-023 slice 2. The tighten waits for it, and for slice 2 updating `client.ts`'s settings
  body parse.
