# F8 report form and words

Pushed `agent/T-048-f8-report-words` at `315100869609db2542666a1fd5025c4fae72f6db`. The worktree is clean.

- `ReportPanel.tsx` lets edited text be sent after a late success and queues thanks for a report accepted after its call form leaves.
- `safetyOutbox.ts` tracks the submitted draft by the report key. It protects the fallback shown by another open message form, clears same-form words acknowledged by a successful report, and drops draft records on dismissal, supersession, and session close.
- `f8ReportWords.test.ts` first reproduced 761, 817, and both 732/743 orders in `f68cfab3c906dd294ea9a900171a4c94270749f8`. All four assertions now pass. The 13 tests also cover reopening, identical words retyped in the same form, a successful retry from the box, session cleanup, U1 for 818, and U2 for 819.

All faults were loaded individually with Jest caching off. Each run recorded its module marker and failed the expected assertions.

| Planted fault | Assertion failures | Log |
| --- | ---: | --- |
| 761 old snapshot takes the edited text | 1 | `761-old-snapshot.log` |
| 817 old call guard suppresses report thanks | 1 | `817-old-call-guard.log` |
| 743 old fallback comparison uses equal words | 2 | `743-old-fallback-equality.log` |
| 579 guard for another open message removed | 1 | `579-lost-open-message-guard.log` |
| 743 superseded refusal retains the submitted draft key | 1 | `743-retained-submission-key.log` |
| 743 session close retains submitted drafts | 1 | `743-retained-session-drafts.log` |
| 761 unchanged report is enabled again | 2 | `761-duplicate-send.log` |
| 817 a call Block is passed as unseen | 1 | `817-call-block-unseen.log` |
| 818 a Block can queue report thanks | 1 | `818-block-thanks.log` |
| 819 a nested receipt loses the enclosing claim | 1 | `819-lost-claim.log` |

Yaarian typecheck and lint passed. All 68 near suites passed, with 1,189 tests. Jest reported force-exiting a worker during teardown. The focused suite passed again after restoring the product files. The full app run and repo-wide check were not run.
