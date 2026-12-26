# T-053 K3c1b: a linked code follows the newest account, and a closed account's call ends for the other too

The review of K3c1 failed (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only: `data/reviews/t053-k3c1-opus-r1.json`, each finding with a tried repair; probes and logs `ship/reports/review-artifacts/T-053/k3c1-opus-r1/`). This is the fix pass; K3c2 follows right after it on top.

**Branch:** `agent/T-053-k3c1b-newest` from `d4c1ef37` (`agent/T-051-j4b-server-in`, the joined server; another agent runs its full test run there: only read that folder).

First commit: 531 and 532 as red tests of our own (from `older-code.probe.test.ts` and `call-end.probe.test.ts`).
1. **531 (BLOCKER):** at the use of a linked code, under the key and after the check of the line, the newest closed account of the line is looked up; its key is taken too if it is another one, in the order of locks that the scans demand; `succeed()` carries over from that one. The rule in one sentence: a new account never knows fewer blocks and restrictions than the newest closed account of its line. If that newest account is suspended or banned: the answer of a bad code (403), the code stays. Also when the successor is closed, or blocks somebody, exactly between the lookup and the lock.
2. **532 (MAJOR):** `closeForPerson` during a call or a ring: the other person gets the same event, at about the same time, as after a block, also when the command runs in another process; all four cases (accepted, ringing; as caller, as callee), and nobody gets it twice. Prefer the way that `decide.ts` uses for a suspension, if it holds here; say which one you chose and why. If an ordinary deletion by the person's own app is concerned too, repair it with the same line and say so.
3. **533:** tests for the 30 days, the ending of the call, and `unsure` in `closeForPerson`.
4. **534:** `barred` where the newest account of the line is suspended or banned, whichever account of the line was named.
5. **535:** (a) at line 112 look at the phone again, as line 96 does; (b) the violated index of the line answers 403, not the 409 of a handle.
6. **536:** one sentence in the README: linked codes work only while `INVITATION_REQUIRED` is on. **537** goes to the design of the erasing job; nothing here.

At most 300 lines with tests; past 360 stop and say where to cut. Checks: `auth/**`, `staff/**`, close and delete, calls, the lock scans, typecheck, lint, `scripts/check.sh`; NO full backend run now (the joined server's run has the turn), one test run at a time, at most 2 workers, own database `yaarian_k3_test`. One deliberate fault for each promise. Commands, trailer and the way to finish as in `k3-brief.md`. Text `data/pr-t053-k3c1b-body.md`. If nothing is unclear, begin; else at most 8 lines with your recommendation first.
