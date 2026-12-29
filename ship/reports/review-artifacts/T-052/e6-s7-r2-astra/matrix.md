# T-052 E6 S7 round 2, Astra

See result.json for individual dispositions. All local paths below are relative to data/t052-s7r2-a. Run scripts from the worktree root. Tests used only slot B, two workers, port 5433. first.sh runs the build and tracked backend typechecks at five detached commits. static.log shows only ignored-file lint errors. tracked.sh and tracked.log verify all tracked JS/TS files. base.log records 13 passes, 111.55 s elapsed. Test-body totals are 65.922 s for the model, 110.230 s for worlds and 21.848 s for the cases. Additional seeds 18004, 46203, 777 and 90483 passed in 79.524, 82.544, 70.850 and 68.035 s. No machine clock changes. Hour rollover was assessed by source inspection. The comparison rounds elapsed age and does not subtract hour-of-day fields.

## Evidence index

database.sh runs clean.sh, small.sh and extended.sh. last-tests.sh and verify-delay.sh are targeted follow-ups. review.config.mjs uses isolated Vitest projects. opus.mjs and astra.mjs are the old fault sources. plans.sh extracts the Astra fault list. extra.mjs, checks.mjs and delay.config.mjs carry new probes. marks.log records module evaluation and the actual writes where instrumented. A nonzero group exit is expected when any fault is caught. Check each project line and assertion in the log. The post-release slow attempt produced 503 and unhandled rejections without proving any write, so it and f7-slow are excluded.

| Prior ID or control | My observation | Log |
| --- | --- | --- |
| 2101 | hidden and visible both failed on accounts.receive_calls. Two autocommits each affected 12 rows. A real batch stops. END still escapes. | live, opener |
| 2102, 2080 | profileOnly passed. O5 failed in judge on no vs reached. Both under- and overpromoting a decline failed against answered. Independent mark and affected-account checks cover incoming, held, closed, suspended, higher and two-request histories. Reports contribute separately to accountUsage. | code, suspended, check |
| 2103 | Early expiry and +/- one-hour code changes fail on invitations. Hash one hour early fails on sign_in_hash. The invitation case jumps from hour 23 to 46, missing both delayed hash faults there. | code |
| 2104 | split failed on opener_asked_by and O20 on chat_erased_at. | opener |
| 2112, 2087 | Header now identifies the epoch, date and wall-clock exceptions. | delta.sh |
| 2105 | temporary affected one row and failed at first v1 PUT. | seed |
| 2106 | room failed on early call_participants removal in both seeded and fixed cases. | held, seed |
| 2107 | endings failed on declined vs cancelled. | seed |
| 2100, 2088, 2089, 2111 | Seed 18004 passes. Both directions tried and an actual app.inject trace agrees with all 38 entries including GETs. After chat erasure the C/F probes have a real call and request. After bare removal G/H has a real call but no request. The practice request ID is synthetic throughout. One default seed in supplied PR text and source. | seeds, marks |
| 2108 | go erased seven copies and failed with more than the line changed. evidence failed at reports.evidence_text. | seed |
| 2081, 2091 | O1 premature messages, O2 missing erase_late, O3 residual friendship warmth, O6 install_hash, O18 forbidden profile_erased_at. The saved-only variant passes unless E saves a profile. | bar, suspended |
| 2082 | O4, O10 and O21 cause 23514 accounts_profile_erased_check, then the explicit erase_failed assertion. No invalid profile commits. O20 fails directly at stamp. | suspended, marks, opener |
| 2083 | Clean exact 48 h passes. Chat and request thresholds changed independently by one hour fail before or after. The request story checks 383 and 384.5, not exact 384. Floating tolerance 3.6 ms. | base, opener |
| 2084 | O7 call-step catches deletion instead of waiting. O8 friend-request-end catches nothing_due, loop-all passes. O11 profile-step catches missing work, ended passes. O12 ended catches null. O13 f7-clock catches 204/404 reversal, line passes. | old |
| 2090 | G7 checks late completion and removal after settlement. O16 separately leaves erased_at missing in seed 1. | base, seed |
| 2103 follow-up | Seed 1 caught +12 h at age 30. S7e caught both +1 and +12 h at 24.5. The older small-clean case caught +1. | seedHash, receipt, backing |
| 2105 follow-up | A delayed v3 PUT is misattributed to POST friend-requests. The paired GET/PUT mutation in overlap.sh passes despite four inserts and removals. Serial control fails on first GET. | delay, overlap, marks |
| 2109, 2110 | Duplicate accepted IDs cause six differences. Valid practice creation bodies in both probes. Profile text weekend_100 and weekend_200 still collapses inside CHANCE, 14 of each actual value. | worlds, marks, base |
| 2085, 2086 | O14 gives one difference at hour 47. O15 gives 70 header differences. Date and request ID vary. Content length is excluded too, so wrong length alone would escape. Event sorting blanks new IDs first. Ties sharing later references may still depend on arrival order, no observed false red. | worlds |
| Other controls | O9 late pair_notice, O17 changed state while waiting, O19 missed account completion, Astra line forbidden erase_line.line. | opener, seed, suspended, live |

The clock steps do not bracket every individual deadline. For example, in 18004 the first hashes are observed at age 25, the short code at expiry plus 20 then 25, and a later hash at 23.5 then 24.5. runOut visits only remaining marks. The small clean has no extra day in due. Chats and requests still have a separate latest bound. The 25-hour linked-code exception affects finishing the account only.
