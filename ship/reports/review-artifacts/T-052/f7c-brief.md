# F7c: six small improvements of the independent erasing tests (T-052), tests only

Branch `agent/T-052-f7-independent`, start `b73733e8533d249c0caef0c2df633a5a543c33b6`. The fresh Opus review gave PASS there with six MINOR findings, all about the tests: `f7-o/t052.json` beside this file; ready-made cases P4 and P5 in `f7-o/probes.part.ts`, faults in `f7-o/faults.mjs`. They are repaired now, so that the last review reads the final head. No product code changes.

| Finding | What must be true afterwards |
|---|---|
| F-T-052-862 | Case 8 has a limit of its own of 30 s, with one line that says why (two writers wait 2 s each by design). |
| F-T-052-864 | Case 5 "erase" is not red without a fault when the test process stands still between its last look and the release: that miss is tried again on fresh fixtures like a missed overlap, at most three times in all. A round that says `erase_failed` for any other reason stays red. |
| F-T-052-861 | Every ending of case 1 that is not symmetrical is tested with D on both sides of the pair (`account_a` and `account_b`), by construction, not by chance. Keep the time in mind: only the sides that differ, not everything twice. |
| F-T-052-860 | New case: the clock set back by 23 hours, a chat that ended 30 hours ago stays (P4). |
| F-T-052-865 | New case: one chat that cannot be erased does not hold up a due one beside it (P5). |
| F-T-052-863 | The three writers of case 8 that are refused in an open chat too: a call that still rings at the end replaces the old declined one for "accept" and "token"; the accepted friend request is either replaced by one that would write, or is taken out of the case and named in the table as not testing the end. |

Expected answers that stand today do not change. If the product answers something else than the design says, stop and show me.
A file that passes 400 lines is split by subject (`f7-pairs.test.ts` or a better name).

**Proof:** all F7 files three times green; typecheck; lint; then one by one, module cache off, proven loaded, restored in a `finally` block: o1, o2 and x5 of the reviewer (x5 for each side, each must be red every time, three runs), your faults 1, 5 and 8 again, and for 864 the reviewer's 300 ms pause, which must now end green. Table in `data/f7c/pr-body.md` (the final text for the pull request: cases, faults, what is not tested).

**Rules:** as in `f7-brief.md`; scratch `data/f7c/`; database `yaarian_f7_test`, dropped at the end; one worker; a run that takes longer than a minute is split. Commit with your trailer, push only your own branch by name. No product code, no older test, no install, pull request, push to `main` or force-push. A dcg block or a refused request: stop, report code and command. Leave the scratch until I copied it.
