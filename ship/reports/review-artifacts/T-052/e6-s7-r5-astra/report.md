# Astra • T-052 E6 S7 • D-627 delta
- S7a e43752615 PASS. F-T-052-2190 and 2200 fixed. Both heads showed 24 committed edits. Only the repaired head raised the busy alarm.
- S7b 84e4d0b42 PASS. F-T-052-2201 fixed. Removing replica passed before and now fails with “moving the time wrote into the journal”.
- S7c e98a7b24d PASS. No independent delta. The model retained the alarm after the job caught the error.
- S7d 7bf81a7c5 PASS. No independent delta. The two-world test retained the same alarm.
- S7e 5d2ed5dfa PASS. No independent delta. The fixed story retained the same alarm.

MINOR F-T-052-2225 [ordinary mistake] new, open, non-gating. At test-s7-model.ts line 362 the first call alone clears busy.
The watcher missed a third overlap and in a separate schedule signalled after both calls ended. Each run already had its first alarm.
Count outstanding calls per client through the alarm and snapshot. See barriers.txt and barriers.log for the deterministic failure.
The initial diagnostic timed out and was excluded. Recovery, lost connection, early return, pool reuse and all six journal combinations checked.
Build, typecheck and 14/14 baseline tests passed. Idle DO, chained commit, latest end and pending decline faults failed as intended.
Full suite left to the orchestrator. No tracked edits. No open BLOCKER or MAJOR.
Verdict PASS
