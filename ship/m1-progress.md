# Yaarian M1 progress (ledger; plan: tasks/M1-plan.md; decisions: ship/decisions.md)

Updated: 2026-12-18 21:06 EST by the orchestrator. Updated whenever a PR is opened, reviewed, fixed or merged.
Forecast: earliest 2026-12-23, likely 2026-12-28, latest 2027-01-08 (plan revised for D-001; first baseline was
2026-12-22 / 2026-12-24 / 2026-12-31).
Hours are wall-clock. "Human wait" = hours a PR or task sat waiting for a human decision or merge.
Verdicts: A = Astra reviewer, O = Opus second reviewer, with the round number.

## Per PR

| ID | PR | Planned lines | Actual lines (+/-) | Review rounds | Fix passes | Hours | Human wait h | Verdicts | State |
|---|---|---|---|---|---|---|---|---|---|
| M1-A (T-009) | #7 | (pre-plan) | +3908/-56 | 9 | 3 | (pre-plan) | (pre-plan) | A8 FAIL, O9 PASS (final pass-3 pair) | MERGE HOLD (D-001) until D-004; then after T-016 PASS |
| M1-A2 (T-016) | #10 | 400 | +502/-130 (365 non-test) | 1 | 1 (stopped) | 1.5 impl + 0.6 review | 0.3 (D-002 so far) | A1 FAIL, O1 FAIL (7df1c84); CI yaarian PASS at 7df1c84 (first run, 213 + 82 tests) | MERGE HOLD (D-001); retargeted to main 21:01; fix pass waiting on D-002 |
| M1-A2.fix1 | #10 delta | 250 | - | - | - | - | - | - | waiting on D-002 |
| M1-A2.2 | - | 350 | - | - | - | - | - | - | not started |
| M1-A3 (D-004) | - | 300-500 | - | - | - | - | - | - | waiting on D-004 |
| M1-B (T-010) | #9 | 335 (narrowed) | +5885/-36 (narrowed delta 335) | 6 | 1 (narrowed pass) | (pre-plan) | 0.7 (D-003 so far) | A6 FAIL (c9c652f: 1 MAJOR, 2 MINOR) | blocked; waiting on D-003 |
| M1-B.fix | #9 delta | 150 | - | - | - | - | - | - | waiting on D-003 |
| M1-P.1 / M1-P.2 | - | 400 / 50 | - | - | - | - | - | - | waiting on D-006 |
| M1-C.1 (T-011) | - | 400 | branch 0a39d5a: +699/-1 (to be split) | - | - | - | - | - | blocked on M1-A merge |
| M1-C.2 | - | 300 | - | - | - | - | - | - | not started |
| M1-D.fix (T-012) | - | 40 | - | - | - | - | - | - | not started |
| M1-G.1..6 (T-018) | - | 200/350/300/400/250/350 | - | - | - | - | - | - | not started (after M1-B accepted) |
| M1-F.1..7 (T-015) | - | 250/400/350/200/400/350/250 | - | - | - | - | - | - | not started (M1-F.2+ after M1-P.2) |

## Human decisions and merges (open)

1. D-002 T-016 fix-pass seat after the provider stop: asked 20:46; need by 2026-12-19 morning.
2. D-003 T-010 extra narrow fix pass: asked 20:27; need by 2026-12-19 morning.
3. D-004 media-termination guarantee: asked 21:06; need by 2026-12-20 (PR #7 and PR #10 on hold until then).
4. D-005 seat-name scrub in older task specs: asked 2026-12-18; need by 2026-12-20.
5. D-006 native prototype build route, devices and network path: asked 21:06; need by 2026-12-19.
6. Merges pending: PR #11 (review protocol), PR #13 (operator CI hardening).

## Log (EST)

- 2026-12-18 20:26 T-010 A6 FAIL recorded (T-010.6), T-010 blocked.
- 2026-12-18 20:32 T-016 A1 FAIL recorded (T-016.1).
- 2026-12-18 20:37 T-016 O1 FAIL recorded (T-016.2); fix pass 1 launched on the Sol implementer.
- 2026-12-18 20:38 spec PR #12 (T-016 fix pass 1) merged.
- 2026-12-18 20:40 T-016 fix pass 1 stopped by a provider cybersecurity flag; uncommitted edits left in place,
  nothing pushed (head 7df1c84). Escalated as D-002.
- 2026-12-18 20:44 M1 plan PR #14 merged (required checks green). (Earlier entries said 20:55 and 21:00; corrected
  from GitHub timestamps.)
- 2026-12-18 ~20:50 human decision D-001 received via the operator (external audit); recorded in ship/decisions.md.
- 2026-12-18 21:01 PR #10 retargeted to main and reopened; first yaarian run on T-016 code: PASS.
- 2026-12-18 21:03 hold notices posted on PR #7 and PR #10.
- 2026-12-18 21:05 PR #15 (D-001 changes to the T-016 brief and the M1 plan) opened; merged after required checks passed.
