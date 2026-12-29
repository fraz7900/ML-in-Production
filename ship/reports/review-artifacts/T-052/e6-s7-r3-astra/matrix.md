# T-052 E6 S7 • Astra • D-609

The five decisions in result.json apply to each slice's own delta. S7c through S7e depend on two failing slices. Hold the stack. These are limitations of the tests. I found no failure of the unmodified erasing job.

Reproduce in this detached worktree with the absolute scripts baseline.sh, replay.sh, limits.sh and last.sh in this directory, in order. Each acquires slot b. finish.sh removes only the two assigned databases. Configs transform modules in memory. marks.log includes module evaluation and selected runtime observations. The fault groups have mixed expected outcomes. Inspect the individual assertion and control, not the shell exit. The first last.sh attempt loaded no tests due to the seed initialization order. The corrected run supplies all last.sh results. For the DO trial use verify.log, not the malformed auxiliary trial in audit.log.

## Findings and checks

| IDs | Evidence |
|---|---|
| 2160, 2161, 2162, 2145 | verify.log and stories.log. END commits changed and restored 12 rows. END and chained commits fail on receive_calls. A comment before COMMIT shows 7. A semicolon in an alias passes, a batch stops. An idle SQL error yields one look, an error inside a transaction yields none. Savepoint recovery followed by commit shows 7. The simulated reset and actual termination both set the lost-answer alarm. No hang observed. |
| 2190 | own.log doError passes after two real commits and a caught SQL error. doProof sees 24 changes. verify.log old_tagged fails closed, tagged passes. Dollar quoting with a tag makes the regression visible. The untagged form already escaped the older check. |
| 2192 | own.log parallel stops on separate SELECTs issued together. verify.log old_parallel passes. Each pending listener sees the first completion. |
| 2105, 2147 | seedfaults.log delay, overlap and undone detect consent writes. The route named at detection can be a later POST. The journal identifies the actual rows. rolledBack passes. audit.log shows both errors with the original cause. Settling requests in finally does not attach a rejection handler immediately when they start. |
| 2165 | seedfaults.log goBack catches the large rewind. audit.log and marks.log expose the accepted .908900 to .908100 descent. micro.log passes on both revisions. The new comparison discards microseconds. |
| 2191 | compare.log old_replica fails on an account change during go-on. replica passes with the same 12 changed accounts. The journal exempts all replica sessions, including the product connection. |
| 2166 | seedfaults.log report overwrites one earlier copy and fails the INSERT-only rule. The final list checks all inserted IDs and initial evidence_text. It does not independently authenticate an initially wrong probe copy. |
| 2167, 2143 | bios.log catches the replacement on day 1 and the suffix in 14 comparisons. times.log confirms the intentionally retained whole-hour limitation. The ASCII border still treats a standalone ID-shaped string in arbitrary text as an ID. |
| 2163, 2164 | stories.log savedBar and profileEarly fail on profile_erased_at. profileLate fails at 672.5 on still there. The suspension case checks populated bio, interests and languages, then compares the selected fields except used. The watcher covers profile_set during the job. |
| 2140, 2141, 2142, 2146 | stories.log catches the later closing via erase_late, later chat end via not emptied by hour 72, incorrect mark via answered versus no, and both fresh confirms via 200 versus 404. Lift checks closed before and after. The block story sees ten messages at 40 hours. The receipt check verifies the prefix and the mutations demonstrate usable receipts. |
| 2194 | verify.log noRequest passes even with usedClosedDeclined. A missing action alone did not evade the mutant in decline.log. The fixture should assert a declined row before deletion. |
| 2084, 2144 | anchors.log O7 through O13 in the corrected header order fail on a wrong deleted count, nothing_due, missing work, null end and 204 versus 404. The round-two Opus folder supplied result.json and fault files but no separate matrix.md. |

## Journal boundaries

The trigger list freezes at setup. audit recorded zero for a later-created table. The normal schema has already migrated at setup. The artificial out-of-order case records 13 writes since the initial mark and zero since a mark taken while the first transaction is open. The pre-probe, clock, receipt and command marks follow quiet(). Each report and block follows a settled probe or the preceding quiet check. Two idle samples cannot rule out work scheduled after the reply. A timer committing after onlyTheLine returned produced 12 entries after the last check. I found no such pending writer in the normal path. The late-table and detached-work examples are limitations, without a demonstrated regression on the old snapshots.

Reports allow INSERTs only, with no target or count check. Blocks still allow any operation on blocks and a matching friendship update that sets removed_at, even if other columns change in it. This is broader than the intended block effects but inherited from the old table exemption and removal predicate. The new consent removal check is scoped to the pair. The command permits only monotonic erase_line UPDATEs in the journal, subject to the two demonstrated gaps. Keep the snapshot checks alongside the journal or explicitly isolate the simulated clock from always-enabled auditing.

## Three additional product faults

The timing comparison in hours.log used the same line shift on the two revisions. One hour early failed 3/7 tests before and 5/13 after. One hour late failed 1/7 before and 1/13 after, both on the opener at 48.5 hours. The seeded model allows the 48–72 hour chat window. A one-hour delay inside it alone does not violate the 72-hour promise. The opening story checks prompt work, and reqCheck in own.log separately fails at 384.5 hours. The shifted line also affects eligibility to report and act. Older chat-step and friend-request-end tests turn red in backing.log. A profile-only one-hour delay fails both +1 minute profile-step examples and the new 672.5 story. No timing coverage regression found.

The opener story rejected a one-day change to friendships.since with “forbidden: friendships.since” and lost blocks with “gone too early or must stay: blocks” (own.log). Seed 1 rejected deletion of seven unpreserved reports with “gone too early or must stay: reports” (compare.log).

