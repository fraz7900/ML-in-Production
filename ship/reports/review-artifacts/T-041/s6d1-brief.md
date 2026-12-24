# T-041 S6d1: the proof from beginning to end (tests)

**Read:** `ship/reports/review-artifacts/T-041/t041-s6-design.md` section **11** (the paragraph "S6d1 proves from beginning to end" is the task, word for word), section 12 test 15, section 13 row S6d1; `pr-t041-s6c2-body.md`; D-407, D-444, D-472.

**Branch:** new `agent/T-041-s6d1-whole-way` from `10470d80`, same folder. S6e1 (the personal switch, with S6f in it) comes from another builder on `agent/T-041-s6e1-setting`; I send you its head, then you merge it in (ordinary merge) before your full suite.

Through the real routes and two sockets: a call made by asking and accepting, both tokens given out, then each of the eight endings (suspension, ban, restriction, switch off, block by either, closing, time up, hang-up): ended within 5 s with the right `end_kind`; token and join refused; the clean-up recorded; both can start a new call; for 1, 2, 3, 5 and 6 the other person gets the same events and reads as in 8. The same for an open request, as the design says.
What S5's tests already prove for a call that was put in by SQL is named, not written twice; new is that the call comes from a yes.

About 300 lines, one table-driven test file if possible; past 380 tell me; more than 420 stop with the cut. Every row with one deliberate fault that turns it red. If a row shows a real hole: stop and show me before you change code. LiveKit only as the stand-in that the other tests use.
Checks, commands (**no heredoc, no `sed`**, no variable in a redirect), scratch, text (`data/pr-t041-s6d1-body.md`) and finish as before. The full backend suite and `test:e2e` once at the end, when no other suite runs.
