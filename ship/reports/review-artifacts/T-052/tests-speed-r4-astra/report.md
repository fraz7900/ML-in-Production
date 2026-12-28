# T-052 Astra delta review — PASS
Base `88f53c446efbec83abc02a35daa4e1631e38379e` to head `52e3ef6bd987294936ff94c85b63018de0376341`. Two files, +31 / −11.

**F-T-052-1780 fixed.** The unchanged page counted 88,121 against 200,000. Each fault still returned ten people with five reports each and failed the upper-bound assertion.

| Fault before paging | Count | Log |
| --- | ---: | --- |
| Round 3 materialized targets, 800 scans | 3,266,821 | cte.log |
| Correlated count against reports and accounts | 3,256,021 | early.log |
| Grouped left join, 3,196,000 discarded by join filter | 6,466,821 | join.log |

The gathered-list case counted 3,209,800. Restoring the base counter failed its >200,000 assertion at 9,000 (clean.log, oldcounter.log).
The upper bound retains all previously counted work. I found no lost fault coverage. The 4,000 lower bound checks capture only. Cost inside one expression remains invisible to both counters. I found no documented regression from this limit.

**F-T-052-1781 fixed.** Cleanup took 10,082 ms with the old release and 78 ms at head (oldrelease.log, clean.log). Both writes completed before the rejected COMMIT. The reply was unsure without a code. Returning busy and adding a synthetic code each failed deep equality (busy.log, leak.log).

**F-T-052-1990 MINOR, new, open** [ordinary mistake] `codes.test.ts:140` declares a boolean but receives the COMMIT Error from budget.ts:133 (clean.log). Forwarding works. Match pg with `discard?: Error | boolean`.

Both files passed 24 tests. All 552 staff tests in 45 files passed. Workspace typecheck and lint exited 0. No full suite or CI run.
baseline.sh and faults.sh record the commands. probes.mjs marks each in-memory change. No tracked edits. Neither assigned database remains (drop.log).
