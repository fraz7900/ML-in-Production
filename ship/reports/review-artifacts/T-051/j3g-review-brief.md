# Review: the repair J3g of the small cleaning tests, and the rest of the shutdown (T-051), round 2

Fresh reviewer, no part in writing it. Read `PROJECT.md`, `docs/review-protocol.md`, `docs/lessons.md` Part D, D-549 in `ship/decisions.md`. Branch `agent/T-051-j3f-small-tests`. **Yours is only what differs from the joined server: `git diff 27c2e354..<head>`; the full ids are in my message.** The joined server `27c2e354` itself (J3e, F4, P1, contract) has passed its reviews. The builder's brief with every point is `j3g-brief.md` beside this file; the round-1 brief `j3f-review-brief.md`.

Old results in the main checkout `/home/fraz79/projects/paseo-trial-repo`, read only: `data/reviews/t051-j3f-{o,s}-r1.json` (510 to 512, 520 to 524), `t051-j3e-{o,s}-r2.json` (471, 472, 490, 500 to 502). Probes: `T-051/{j3f-s,j3f-o,j3e-s,j3e-o}/` under `ship/reports/review-artifacts/`. **Every one of these old points gets a line: "repaired", or a reproduction and the smallest thing that remains.** New ids: O (Opus) F-T-051-530 to 539, S (Astra) F-T-051-540 to 549. Result `data/t051-j3g-<who>-r2.json`.

**Look at this**
1. 520, 521: the round-1 faults unchanged (runs exactly twice, ends after a success, second pass beside a running one, `close()` waits one turn only, timers left, `app.ts` does not wait, does not close). Can a test hang or fail by chance?
2. 522: is the rule for `account_erasures` now as strong as the one for `invitations`? The shared code: did the rule for `invitations` lose anything? Real files clean, no false alarm.
3. 523: is a connection ever kept, is a failure of the statement taken for a missing connection or the other way round?
4. 490, `src/index.ts`: after `app.close()` the process ends by itself, exit 0, or 1 when the close failed, at the latest 2 seconds later. Healthy stop, silent database, a close that fails, a second signal during the stop, an error during those 2 seconds, a stop during the start (unchanged?). Can something that must still be written be cut off? Is the new test with the real program (`src/index-shutdown.test.ts`) sound: does it leave a process, a port or a schema behind, is its limit of 2 seconds for a healthy stop safe on a slow CI machine?
5. 471, 472, 500 to 502, 524, 512: test, comments and README true against the code.
6. Nothing else changed: contract, migrations, limits, other older tests.

**Rules:** as in `j3f-review-brief.md` ("Rules" and "Form of the result"), with these changes: own test databases O `yaarian_j3go_test` (second run `yaarian_j3go_b_test`), S `yaarian_j3gs_test` (`yaarian_j3gs_b_test`), dropped by you by their full names; scratch only in `data/j3g-<who>/`. I ran the full server suite at the head; you run touched tests, probes and faults only. No read-back: start, and finish with the verdict, old points and new findings in one line each, answers to the six points, what you did not verify.
