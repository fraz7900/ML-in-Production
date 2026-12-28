# Astra S6b1b round 2 — PASS

F-T-052-1820 fixed at 9269e00e. No new findings. The seven new cases failed four assertions on d86c7b89 (three young holds and ringing) and passed at head. All 830 requested tests, typecheck and lint passed. The initial sandbox run in suite.log lacked database access. See head.log for the completed run.

The single terminal list drives selection, deletion and warning. Only tests repeat it in erase/. A future non-null value stays late. Migration 001 forbids NULL (23502 confirmed). If that ever changes, a held NULL suppresses late and would need an explicit check. The mixed pair gave both words and reverted to room only once both calls were terminal and held. Startup still refuses all.

Four marked faults failed by assertion. acceptedOnly missed ringing, noAcceptanceTime missed accepted, oldWins lost late at 61 minutes, earlyRoom warned at five minutes. See faults.sh and matching logs.

One overdue pair with 20,000 terminal calls, nine warm samples alternating order, median milliseconds before → after. All held by cleanup 7.538 → 7.746. None held 1.831 → 1.743. See cost.log and extra.txt. Both test databases removed. Full suite left to orchestrator per brief.
