# T-015 Phase 1: Opus check (D-066) at b78929d

Reviewed head b78929d (PR #79, base main). Delta 173f968..b78929d plus regression check of round 1 (F-T-015-101..110).
Code anchors are at the PR base a1e7c31 unless noted.

## Round-2 IDs

| ID | Status | Where (call-lifecycle.md) |
| --- | --- | --- |
| F-T-015-201 | fixed | 49, 99-100, 175-191; test row 314. Loser 409 owes one guarded GET while intent and deadline live; false/absent marker -> answeredElsewhere with no token/mic/end; cancelled/ended -> its own terminal reason. Matches PR #77 (2088326) lines 99-101, 138-141. |
| F-T-015-202 | fixed | 63, 113, 186-189; test row 315. Consumed (by GET or POST) vs abandoned intent; a late duplicate for a consumed intent sends no join and no end. Matches PR #77 132-134, 151-154. |
| F-T-015-203 | fixed | 18-21. #70 -> #76 -> #80 (T-028 slice 1c, open) -> T-014 Contract A -> backend A. Matches D-106 merge order and PR #77 249-254. |
| F-T-015-204 | fixed | 66-78; test row 316. `Call-View: 2` on accept POST and recovery GET, checked against the deployed backend before Accept is enabled. Scope wording: see F-T-015-302. |

Round 1 (101-110): no regression found. The new 409 rule extends the F-108 owed-read logic, keeps F-102's
"no end without proof" (lines 104-106, 185) and the deadline-wins rule (lines 99-100 "while ... deadline are live").

## F-T-015-301 reproduction (code trace, MINOR)

Backend accept on a still-ringing call, services/backend/src/calls/routes.ts:
- 311: state not ringing -> 409 `conflict` (race / terminal; after T-014 backend A also the loser, PR #77 line 101).
- 303, 328: 409 `ring_expired`.
- 312-315: ringing call, `ringEligibility` fails -> **409 with an eligibility reason** (`no_mutual_consent`,
  `receiving_off`, `quiet_hours`, `not_warmed_up`, `blocked`, ... packages/shared/src/calls.ts:225-262). The UPDATE
  never runs, so the call **stays `ringing`** on the server.

Design at b78929d:
- line 49: "Accept 409 or ambiguous failure keeps the intent live and requires a fresh GET."
- lines 175-178: "An accept 409 ... Keep `accepting` ... mark one fresh guarded GET owed".
- line 183: "A fresh ringing read keeps polling."

Sequence: callee taps Accept at t=5 s of a 60 s ring; the callee's quiet hours begin (or the caller withdraws consent)
between ring and tap -> POST answers 409 `quiet_hours` -> slot stays `accepting` -> owed GET returns `ringing` ->
poll every 2 s -> ... -> at ringExpiresAt the slot ends `ended(expired)`. The user sees "accepting" for about 55 s,
the terminal reason is wrong, no decline is sent and the caller rings until expiry. Fails closed (no token, no mic),
so no rule is broken. At 173f968 ("definitive failure -> teardown") this case ended at once; the narrow pass made
every 409 non-definitive.

Suggested fix: treat only `conflict` (and `ring_expired`) as owing the guarded GET; treat a 409 eligibility code as
definitive (teardown with that reason). Or, equivalently: if the owed GET after a 409 still returns `ringing`, end with
the 409's reason instead of polling. Add one test-row case: 409 `quiet_hours` + ringing GET -> immediate teardown with
the right reason, zero token/mic, and a mutation that removes the code split must fail it.

## F-T-015-302 (MINOR): scope of `Call-View: 2`

Lines 69-70 name "accept POST and recovery GET". Ownership proof is also read by the 2 s poll, socket-open/foreground
refresh GETs in `accepting` (165-170) and the post-conflict corrective GET for a retired decline (103-105). Line 185
ends `answeredElsewhere` on "unavailable proof" after a failed POST, so an unmarked poll/refresh GET after a 503
can end the winning session. Say "every call REST request from the call adapter" and extend test row 316 to poll,
refresh and corrective reads.

## F-T-015-303 (MINOR, outside the narrow delta): remote action after local failure teardown

Lines 93-98 and 102-107 define the remote action for Close/Decline/Cancel/Block and hang-up, but not for teardown
caused by token exhaustion (210), connect failure, permission denial (229) or disconnect (251) while the server call
is accepted. If no `end` is sent, the peer stays in an accepted call alone until the max duration. Specify: a proven
owner's local failure teardown sends one deduplicated `end` (same rules as hang-up); add it to test rows 312/318/319.

## F-T-015-304 (MINOR): D-114 device-only session token not reflected

D-114 (2026-12-20 ~00:10, after b78929d at 2026-12-19 23:33) schedules device-only session-token storage in T-015
Phase 2 with a test. apps/mobile/src/session/sessionStore.ts:15-19 calls `SecureStore.setItemAsync(key, value)` with
no options (iOS default accessibility is not THIS_DEVICE_ONLY). The design's Phase 2 file list and test matrix do not
mention it. Note it as a Phase 2 addition: `keychainAccessible: WHEN_UNLOCKED_THIS_DEVICE_ONLY` for the session (and
install id / cleanup keys), Android backup exclusion for the secure-store data, migration of an already stored item,
and a test asserting the options on every write.

## Scenario mapping (tasks/T-015.md 58-72 -> design test rows)

unsolicited accept -> 309; mismatched reply -> 310; accept/expire/Close/late success -> 311 (end only with proof, per
D-112 and F-102); Block -> 317; disconnect/late publish/unmute -> 318; connected -> 319; stale mute/route/stop -> 320;
hang-up -> 321; local expiry -> 322 and 311; 401/sign-out -> 323; TTL and ws:// -> 324; D-113 -> 325. Each row states
decision-point assertions and one-guard-at-a-time mutations (302-305).

## Implementability anchors (a1e7c31)

- apps/mobile/src/api/client.ts:91-118: single `request()` with fixed headers and no signal; 401 hook (110) fires
  before the body is read, as the design requires. The planned seam (headers + AbortSignal) is additive.
- apps/mobile/src/sync/sessionScope.ts:83-108 (`runDrain`, `close`) and 114-130 (`openScope` closes on 401 before the
  resource sees the reply).
- apps/mobile/src/config.ts:16, 25 (`allowsLoopback`, `resolveAppEnvironment`); packages/shared/src/calls.ts:173
  (`roomTokenResponseSchema`).
- package-lock.json: livekit-client 2.26.3, @livekit/react-native 3.2.0.
- SafetyPanel / onBlockStart in apps/mobile/src/ui/ReportPanel.tsx, ChatScreen.tsx, ProfileScreen.tsx, viewmodel/block.ts.
