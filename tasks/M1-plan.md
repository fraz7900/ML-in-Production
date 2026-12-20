# Yaarian Milestone 1 plan (written 2026-12-18, orchestrator; revised 2026-12-18 for human decision D-001)

Actuals (lines, rounds, fix passes, hours, verdicts) are tracked in the ledger, not here:
`git show origin/ship-ledger:ship/m1-progress.md`. Human decisions: `git show origin/ship-ledger:ship/decisions.md`.
This plan changes only when scope or order changes.
Review rounds follow `docs/review-protocol.md` (pending human merge in PR #11; planned as if it applies): at most
2 rounds per PR (full, then delta); anything still open after round 2 goes to the human as one numbered question.

## Definition of done

M1 is done when all of the following are merged to `main` with the required checks green, each task accepted in the
ledger, AND the release-readiness rule below holds:
1. Backend (T-009 + T-016): consent ladder, friends and chat, calls with ring timeout, LiveKit room tokens behind
   `roomTokenEligibility`, block and report. Uncertain room provisioning and cleanup records are kept until
   reconciled (never settled on a timer, D-001), and media termination meets the guarantee chosen in D-004.
2. Mobile non-call screens (T-010), client state sync (T-018) and voice calls (T-015), proven by unit and
   integration tests with fakes.
3. A native two-device audio prototype (M1-P, D-001): a dev-client build on two physical phones runs
   register -> friends -> consent -> call -> two-way audio, with microphone permission, audio routing, an
   interruption (for example an incoming phone call or another app taking audio) and end and block cleanup. Results
   are recorded in the ledger. It runs BEFORE the T-015 call UI is implemented.
4. End-to-end consent call (T-011) against the local Docker stack, including the real LiveKit media leg, running as
   a BLOCKING CI step (T-012 follow-up).
5. Every PR reviewed per protocol with a recorded verdict; the backend README and PROJECT.md describe the accepted
   limitations with measured numbers (PROJECT.md wording through a human-merged PR).

Release readiness is separate from PR acceptance (D-001): "PR accepted" means a PR passed its review gate.
"Release ready" means no open CRITICAL-severity finding from ANY source (reviews, audits, pre-existing or
out-of-diff findings included). Pre-existing and out-of-diff findings do not gate a PR, but a critical one blocks the
milestone exit and any release.

## Not in M1

- No store builds or uploads (TestFlight, Play), no store metadata. The M1-P prototype build is the only native build.
- No CallKit or PushKit, no background calling, and no real push provider (APNs/FCM adapters stay interfaces).
- No deployment, staging or production infrastructure; local Docker stack only.
- T-014 (accepting-session marker, CallSettings field-level writes) is M2.
- T-017 (durable transactional outbox) is pre-beta.
- Swap Sessions and the AI partner (later milestones). T-003 and T-007 (ML-side tooling) are outside this plan.

## Remaining PRs, in order

Lines = expected changed lines excluding lockfiles and generated files (tests included). Hours = wall-clock for
implementation plus reviews, excluding human wait. Rounds = expected review rounds (max 2).

| ID | Task | Scope (one line) | Lines | Depends on | Role | Critical | Rounds | Hours | Waits on (human) |
|---|---|---|---|---|---|---|---|---|---|
| M1-A2.fix1 | T-016 | PR #10 delta: socket-auth bound, shared provider budget, next-push-after-timeout, config minors | 250 | T-016 round 1 | Claude implementer (or Sol, per D-002) | yes | 1 (delta) | 6 | D-002 |
| M1-A2.2 | T-016 | stacked PR: CreateRoom without redirects, explicit record states, reconcile-only cleanup (no timer), operator recovery, README | 350 | M1-A2.fix1 | same as above | yes | 1 (delta) | 7 | D-002 |
| M1-A3 | new | media-termination guarantee per D-004 (for option (c): participant-joined webhook check, measured three-guarantee test) | 300-500 (split if > 400) | M1-A2.2 | Sol or Claude implementer | yes | 2 | 10 | D-004 |
| M1-A | T-009 | PR #7 (already reviewed): merge on HOLD until D-004, then after T-016 passes | 0 | D-004, M1-A2.2 PASS | - | yes | 0 | 0 | D-004, merge #7 |
| M1-B.fix | T-010 | PR #9 delta: sign-out pending state + restart-during-cleanup test, chat storage banner, parked-import test | 150 | T-010 round 6 | Claude implementer | no | 1 (delta) | 4 | D-003, merge #9 |
| M1-P.1 | new | native audio prototype: minimal dev-only flow and LiveKit audio (mic permission, routing, interruption, end and block cleanup) | 400 | backend branch running locally | Claude implementer + design consultant | no | 2 | 8 | D-006 |
| M1-P.2 | new | two-phone run with a written checklist; results and logs to the ledger | 50 (docs) | M1-P.1 | human or operator with the Claude implementer | no | 1 | 4 | D-006, device session |
| M1-C.1 | T-011 | e2e harness, API client, consent ladder and call signalling flows | 400 | M1-A merged | Sol implementer | no | 2 | 7 | merge |
| M1-C.2 | T-011 | e2e media leg with `@livekit/rtc-node` (join, publish, subscribe, block ends media) | 300 | M1-C.1 | Sol implementer | no | 2 | 6 | merge |
| M1-D.fix | T-012 | make the e2e CI step blocking, fix the T-012 review minors | 40 | M1-C.2, PR #13 | Copilot | yes (.github) | 1 | 3 | merge |
| M1-G.1 | T-018 | `docs/client-sync.md` design (session-wide queues, unknown state, refresh, storage lifecycle) | 200 | M1-B accepted | design consultant (Opus) | no | 1 | 4 | - |
| M1-G.2 | T-018 | acceptance tests first: T-010.5 scenarios 1-6, T-010.4 M2-M4 (fail on current code) | 350 | M1-G.1 ack | Claude implementer | no | 1 | 4 | - |
| M1-G.3 | T-018 | session storage lifecycle: save tracking, sign-out cleanup, start-over | 300 | M1-G.2 | Claude implementer | no | 2 | 5 | merge |
| M1-G.4 | T-018 | session-wide mutation queue, unknown server state, ordered confirmations | 400 | M1-G.3 | Claude implementer | no | 2 | 6 | merge |
| M1-G.5 | T-018 | REST refresh on WebSocket (re)connect and app foreground | 250 | M1-G.4 | Claude implementer | no | 2 | 5 | merge |
| M1-G.6 | T-018 | re-enable consent toggle, call settings and quiet-hours UI on the sync layer | 350 | M1-G.5 | Claude implementer | no | 2 | 5 | merge |
| M1-F.1 | T-015 | `docs/call-lifecycle.md` (CallController states, gen fencing, mic invariant), consultant critique; uses M1-P findings | 250 | M1-G.1, M1-P.2 | Claude implementer + design consultant | no | 1 | 4 | - |
| M1-F.2 | T-015 | CallController state machine with fakes (API, room, clock) and its race tests | 400 | M1-F.1 ack, M1-G.4 | Claude implementer | no | 2 | 7 | merge |
| M1-F.3 | T-015 | media adapter: room connect, mic publication, track stop, serialized audio-route queue | 350 | M1-F.2 | Claude implementer | no | 2 | 6 | merge |
| M1-F.4 | T-015 | room access: token fetch, `expiresAt` <= 60 s, `wss://` vs loopback `ws://` per environment | 200 | M1-F.2 | Claude implementer | no | 2 | 4 | merge |
| M1-F.5 | T-015 | ring screens: outgoing and incoming overlay, accept, decline, cancel, local expiry | 400 | M1-F.3, M1-F.4 | Claude implementer | no | 2 | 6 | merge |
| M1-F.6 | T-015 | active call screen: mute, speaker, end, speaking indicators, report and block in call | 350 | M1-F.5 | Claude implementer | no | 2 | 6 | merge |
| M1-F.7 | T-015 | wiring into friends and chat, 401 or sign-out destroys the controller, flow tests | 250 | M1-F.6, M1-G.6 | Claude implementer | no | 2 | 5 | merge |

Every PR also gets a fresh Astra reviewer; critical PRs also get a fresh Opus second reviewer. Fix passes get their
own short brief. Stacked PRs let the next slice start while the previous one is in review. M1-P must keep every
product rule: no random pairing, 18+ test accounts only, no camera, and LiveKit signalling only as PROJECT.md allows
(`ws://` on a loopback host in development, for example through USB port forwarding, or `wss://` with a DNS name).

## Critical path

Mobile stream: M1-B.fix -> merge #9 -> M1-G.1 -> M1-G.2 .. M1-G.4 -> M1-F.2 -> M1-F.3 -> M1-F.5 -> M1-F.6 -> M1-F.7
(after M1-G.6), about 45 agent hours pipelined. M1-P runs in parallel with M1-G and must finish (including the
two-phone session) before M1-F.2 starts; the device session is the most likely thing to move the critical path.
Backend stream: M1-A2.fix1 -> M1-A2.2 -> M1-A3 -> merges of #7 and #10 -> M1-C.1 -> M1-C.2 -> M1-D.fix, about
40 hours, about 1 day of slack now that D-004 and M1-A3 are on it.

## Completion forecast

- Earliest: 2026-12-23. Assumes D-002, D-003 and D-006 answered by 2026-12-19, D-004 by 2026-12-20 with option (c)
  or (d), a two-phone session on 2026-12-21, merges within about 4 hours, three Claude implementer seats from
  2026-12-19, at most one fix pass per PR.
- Likely: 2026-12-28.
- Latest realistic: 2027-01-08. Assumes D-004 option (a) or (b), one T-015 slice needs re-slicing or a design task,
  the prototype needs a second device session, two PRs reach the round-2 human question, quota caps cost about a
  day, and holiday gaps of up to two days for merges and the device session.

## Top risks

1. Calls and media (T-015): the mobile call code failed three reviews before. M1-P surfaces native audio problems
   before the UI is built. If an M1-F slice still has an open gating finding after round 2, I stop that slice, ask
   the human once, and turn the failing area into a design task instead of a third fix pass.
2. Media termination (D-004, audit F01/F02): if the chosen guarantee needs infrastructure (option a or b), the
   backend stream becomes the critical path. I size M1-A3 as soon as D-004 is answered and update this plan.
3. Native prototype logistics (audit F10): build tooling, two physical phones and a network path that keeps the
   signalling rule. If the device session slips, M1-F.1 and M1-G continue and only M1-F.2 onward waits.
4. Review convergence: I keep every PR at or under about 400 lines, use delta reviews with stable finding IDs, and
   send severity disagreements to the human instead of running extra rounds.
5. Seat quotas and provider stops: 5-hour caps, operator use of seats, and provider safety stops (the T-016 Sol fix
   pass was stopped on 2026-12-18). I move the branch to a free seat of the same role, relaunch from the last pushed
   commit, and report it; I never work around a provider or guard denial.
6. Human response time (holidays): every merge and decision is on a path. I batch requests, keep stacked work
   moving, and report in the daily status when a wait moves the forecast.

## Audit points tracked (D-001)

In M1: sign-out persistence (open T-010.6 MAJOR) in M1-B.fix; delivery concurrency bounds (pool exhaustion, shared
provider budget) in M1-A2.fix1; the client sync coordinator in T-018 (M1-G); CI that really runs the Yaarian
workflow on every stacked PR (PR #10 retargeted to `main`); native validation in M1-P.
Backlog, release blockers before beta (not M1): moderation and child-safety operations (report review workflow,
escalation and preservation, NCMEC process); in-app account deletion; app privacy labels and data-safety forms;
the durable outbox (T-017); CallKit/PushKit and background calling; a deployment rehearsal.

## Human decisions and merges needed

Decision texts are in `ship/decisions.md` on `origin/ship-ledger`.
1. D-002, seat for the T-016 fix pass after the provider stop: needed 2026-12-19 morning.
2. D-003, one more narrow T-010 fix pass: needed 2026-12-19 morning.
3. D-004, media-termination guarantee: needed 2026-12-20; then the human-merged PROJECT.md limitation PR.
4. D-005, remove seat names from older task specs: needed 2026-12-20.
5. D-006, M1-P build route, devices and network path: needed 2026-12-19.
6. Merge PR #11 (review protocol): needed 2026-12-19.
7. Merge PR #9 (T-010) after M1-B.fix passes: needed 2026-12-19 to 2026-12-20.
8. Merge PR #7, PR #10 and the M1-A2.2 and M1-A3 PRs, in that order, after D-004 and the reviews: needed
   2026-12-21 to 2026-12-22.
9. Merge PR #13 (operator CI hardening) before M1-D.fix: needed 2026-12-21.
10. Merge M1-P.1, M1-C.1, M1-C.2 and M1-D.fix: needed 2026-12-20 to 2026-12-23.
11. Merge M1-G.3 to M1-G.6 as each passes: needed 2026-12-20 to 2026-12-23.
12. Merge M1-F.2 to M1-F.7 as each passes: needed 2026-12-23 to 2026-12-28.
13. Close PR #6 as superseded once #9 is merged (stub deletion already approved): needed 2026-12-20.
14. A two-phone device session for M1-P.2 (human or operator): needed 2026-12-21.

## Carry-forward requirements and gates (2026-12-20)

- T-029 (account-row lock coupling between friends, D-143) MUST land before the consent toggle is mounted (D-053)
  or the Call button is switched on (D-117).
- T-030 implements the T-028 write rule (#106 at 1f06999, D-143), backend first; #95/#94 stay paused until the human
  says otherwise.
- Multi-session login (no task yet): its spec must require bounding or redesigning the cross-device turn-off rule
  (F-T-028-1982) before that task ships (D-142). Until then one session per account is the accepted M1 limit.
- T-014 Mobile A waits for the T-015 Phase 2 stack to merge, then is re-cut from main (D-139).
