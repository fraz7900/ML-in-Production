# Yaarian Milestone 1 plan (written 2026-12-18, orchestrator)

Actuals (lines, rounds, fix passes, hours, verdicts) are tracked in the ledger, not here:
`git show origin/ship-ledger:ship/m1-progress.md`. This plan changes only when scope or order changes.
Review rounds follow `docs/review-protocol.md` (pending human merge in PR #11; planned as if it applies): at most
2 rounds per PR (full, then delta); anything still open after round 2 goes to the human as one numbered question.

## Definition of done

M1 is done when all of the following are merged to `main` with the required checks green and each task accepted
in the ledger:
1. Backend (T-009 + T-016): consent ladder, friends and chat, calls with ring timeout, LiveKit room tokens behind
   `roomTokenEligibility`, block and report, durable room cleanup that never settles inside LiveKit's JWT leeway.
2. Mobile non-call screens (T-010), client state sync (T-018) and voice calls (T-015), proven by unit and
   integration tests with fakes (no device run).
3. End-to-end consent call (T-011) against the local Docker stack, including the real LiveKit media leg, running as
   a BLOCKING CI step (T-012 follow-up).
4. Every PR reviewed per protocol with a recorded verdict; the backend README and PROJECT.md describe the accepted
   limitations with the measured numbers.

## Not in M1

- No device or EAS build, no TestFlight or Play upload, no store metadata.
- No CallKit or PushKit, and no real push provider (APNs/FCM adapters stay interfaces with test doubles).
- No deployment, staging or production infrastructure; local Docker stack only.
- T-014 (accepting-session marker, CallSettings field-level writes) is M2.
- T-017 (durable transactional outbox) is pre-beta.
- Swap Sessions and the AI partner (later milestones). T-003 and T-007 (ML-side tooling) are outside this plan.

## Remaining PRs, in order

Lines = expected changed lines excluding lockfiles and generated files (tests included). Hours = wall-clock for
implementation plus reviews, excluding human wait. Rounds = expected review rounds (max 2).

| ID | Task | Scope (one line) | Lines | Depends on | Role | Critical | Rounds | Hours | Waits on (human) |
|---|---|---|---|---|---|---|---|---|---|
| M1-A2.fix1 | T-016 | PR #10 delta: socket-auth bound, shared provider budget, next-push-after-timeout, config minors | 250 | T-016 round 1 | Claude implementer (or Sol, per D4) | yes | 1 (delta) | 6 | D4 |
| M1-A2.2 | T-016 | stacked PR: CreateRoom without redirects, settle at exp + 60 s + 5 s, leeway guard test, README | 300 | M1-A2.fix1 | same as above | yes | 1 (delta) | 5 | D3 |
| M1-A | T-009 | PR #7 (already reviewed): merge after T-016 passes | 0 | M1-A2.2 PASS | - | yes | 0 | 0 | merge #7 |
| M1-B.fix | T-010 | PR #9 delta: sign-out pending state + restart-during-cleanup test, chat storage banner, parked-import test | 150 | T-010 round 6 | Claude implementer | no | 1 (delta) | 4 | D1, merge #9 |
| M1-C.1 | T-011 | e2e harness, API client, consent ladder and call signalling flows | 400 | M1-A merged | Sol implementer | no | 2 | 7 | merge |
| M1-C.2 | T-011 | e2e media leg with `@livekit/rtc-node` (join, publish, subscribe, block ends media) | 300 | M1-C.1 | Sol implementer | no | 2 | 6 | merge |
| M1-D.fix | T-012 | make the e2e CI step blocking, fix the T-012 review minors | 40 | M1-C.2, PR #13 | Copilot | yes (.github) | 1 | 3 | merge |
| M1-G.1 | T-018 | `docs/client-sync.md` design (session-wide queues, unknown state, refresh, storage lifecycle) | 200 | M1-B accepted | design consultant (Opus) | no | 1 | 4 | - |
| M1-G.2 | T-018 | acceptance tests first: T-010.5 scenarios 1-6, T-010.4 M2-M4 (fail on current code) | 350 | M1-G.1 ack | Claude implementer | no | 1 | 4 | - |
| M1-G.3 | T-018 | session storage lifecycle: save tracking, sign-out cleanup, start-over | 300 | M1-G.2 | Claude implementer | no | 2 | 5 | merge |
| M1-G.4 | T-018 | session-wide mutation queue, unknown server state, ordered confirmations | 400 | M1-G.3 | Claude implementer | no | 2 | 6 | merge |
| M1-G.5 | T-018 | REST refresh on WebSocket (re)connect and app foreground | 250 | M1-G.4 | Claude implementer | no | 2 | 5 | merge |
| M1-G.6 | T-018 | re-enable consent toggle, call settings and quiet-hours UI on the sync layer | 350 | M1-G.5 | Claude implementer | no | 2 | 5 | merge |
| M1-F.1 | T-015 | `docs/call-lifecycle.md` (CallController states, gen fencing, mic invariant), consultant critique | 250 | M1-G.1 | Claude implementer + design consultant | no | 1 | 4 | - |
| M1-F.2 | T-015 | CallController state machine with fakes (API, room, clock) and its race tests | 400 | M1-F.1 ack, M1-G.4 | Claude implementer | no | 2 | 7 | merge |
| M1-F.3 | T-015 | media adapter: room connect, mic publication, track stop, serialized audio-route queue | 350 | M1-F.2 | Claude implementer | no | 2 | 6 | merge |
| M1-F.4 | T-015 | room access: token fetch, `expiresAt` <= 60 s, `wss://` vs loopback `ws://` per environment | 200 | M1-F.2 | Claude implementer | no | 2 | 4 | merge |
| M1-F.5 | T-015 | ring screens: outgoing and incoming overlay, accept, decline, cancel, local expiry | 400 | M1-F.3, M1-F.4 | Claude implementer | no | 2 | 6 | merge |
| M1-F.6 | T-015 | active call screen: mute, speaker, end, speaking indicators, report and block in call | 350 | M1-F.5 | Claude implementer | no | 2 | 6 | merge |
| M1-F.7 | T-015 | wiring into friends and chat, 401 or sign-out destroys the controller, flow tests | 250 | M1-F.6, M1-G.6 | Claude implementer | no | 2 | 5 | merge |

Every PR also gets a fresh Astra reviewer; critical PRs also get a fresh Opus second reviewer. Fix passes get their
own brief `tasks/T-NNN.fixN.md`. Stacked PRs let the next slice start while the previous one is in review.

## Critical path

M1-B.fix -> merge #9 -> M1-G.1 -> M1-G.2 .. M1-G.4 -> M1-F.2 -> M1-F.3 -> M1-F.5 -> M1-F.6 -> M1-F.7 (after
M1-G.6). About 60 agent hours, pipelined to about 45. The backend stream (M1-A2 -> M1-A -> M1-C -> M1-D, about
30 hours) runs in parallel and has about 2 days of slack. M1-F.1 runs alongside M1-G.2 to M1-G.4.

## Completion forecast

- Earliest: 2026-12-22. Assumes D1, D3 and D4 answered by the morning of 2026-12-19, merges within about 4 hours,
  three Claude implementer seats free from 2026-12-19, at most one fix pass per PR, no quota stalls.
- Likely: 2026-12-24.
- Latest realistic: 2026-12-31. Assumes one T-015 slice needs re-slicing or a design task, two PRs reach the
  round-2 human question, quota caps cost about a day, and merges wait up to a day over 2026-12-24 to 2026-12-26.

## Top risks

1. Calls and media (T-015): the mobile call code failed three reviews before. If an M1-F slice still has an open
   gating finding after round 2, I stop that slice, ask the human once, and turn the failing area into a design
   task (as T-010 became T-018) instead of a third fix pass. M1-F.1 is acknowledged before any call code is written.
2. Review convergence: large or unclear diffs keep producing new findings. I keep every PR at or under about 400
   lines, use delta reviews with stable finding IDs, and send severity disagreements to the human instead of
   running extra rounds.
3. Seat quotas and provider stops: 5-hour caps, operator use of seats, and provider safety stops (the T-016 Sol
   fix pass was stopped on 2026-12-18). I move the branch to the spare or another free seat of the same role, relaunch
   from the last pushed commit, and report the change to the human; I never work around a provider or guard denial.
4. Human response time (holidays): every merge and decision is on the critical path. I batch merge requests,
   list each decision with its need-by date below, keep stacked work moving while merges wait, and report in the
   daily status when a wait moves the forecast.
5. LiveKit leeway (about 60 s, measured 2026-12-18): if the human wants the window shortened (D3 option b), it
   becomes a separate post-M1 task, not M1 scope.

## Human decisions and merges needed

1. D1, T-010 one more narrow fix pass after review 6 (Question 1): needed 2026-12-19 morning.
2. D2, remove seat names from older task specs (Question 2): needed 2026-12-20.
3. D3, LiveKit accepted window corrected to TTL + about 60 s (Question 3): needed 2026-12-19; then merge the
   PROJECT.md correction PR by 2026-12-20.
4. D4, seat for the T-016 fix pass after the provider stop (Question 4): needed 2026-12-18 evening.
5. Merge PR #11 (review protocol): needed 2026-12-19.
6. Merge PR #9 (T-010) after M1-B.fix passes: needed 2026-12-19.
7. Merge PR #7, PR #10 and the M1-A2.2 PR, in that order, after T-016 passes: needed 2026-12-20.
8. Merge PR #13 (operator CI hardening) before M1-D.fix: needed 2026-12-21.
9. Merge M1-C.1, M1-C.2 and M1-D.fix: needed 2026-12-21 to 2026-12-22.
10. Merge M1-G.3 to M1-G.6 as each passes: needed 2026-12-20 to 2026-12-22.
11. Merge M1-F.2 to M1-F.7 as each passes: needed 2026-12-22 to 2026-12-24.
12. Close PR #6 as superseded once #9 is merged (stub deletion already approved): 2026-12-19.
13. Any new package for T-015 (for example audio routing) goes through PROJECT.md "Dependencies" and needs an
    Astra supply-chain review; reported to the human if needed (not expected before 2026-12-21).
