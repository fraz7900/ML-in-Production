# T-048 F8 and F8b with T-054 F9

- Pushed joined head `dbf1cbef99539490449b8861148be4484bffe643` on `agent/T-048-f8-report-words`. The worktree is clean.
- F8b repair before merge `df9cfd01d93241ba1014c56cce18129ba7326312`.
- F9 merged without conflicts from `031918e83f76e9ace10439eedff4b9bf8e3a4dfd`.

## Changes

- F8 changes `ReportPanel.tsx` to keep edited report text sendable after a late success and queue thanks for a report accepted after its call form leaves. `safetyOutbox.ts` tracks the draft by report key and preserves the fallback shown by another open message form. `f8ReportWords.test.ts` has the original 13 checks.
- F8b changes `safetyOutbox.ts` to clear accepted text in the sending form after the submission record is gone, prevent that form from re-inheriting equal fallback words, and ignore failures after sign-out. `f8bReportWords.test.ts` adds 24 checks. R4a preserves the draft edited with an added space after Close. R4b clears those words after the late 204.
- F9 changes `ProfileScreen.tsx` to clear the neutral hello line when a newer list removes the friendship, preserve the line for a refused send, and replace a failed hello's retry line when a list confirms the friendship. `askedRequests.ts` uses the highest read-start number for list confirmations and a new number for a completed send. `f9ProfileLines.test.ts` contributes eight checks.

## Red to green

| Cases | Before repair | After repair |
| --- | --- | --- |
| F8 761, 817, 732/743 | Four failed assertions on the original reproduction commit | All 13 F8 checks pass |
| F8b 830/835, 831/836, R3, R4b, and 837 | 14 failed assertions and 7 passing controls on the F8b test-only commit | All 24 F8b checks pass, including R4a and I1, X1, L4 |
| Saved Astra 830 on simulated iOS and Android | Six duplicate-submit failures | 20 of 20 pass |
| Saved Astra 831 on simulated iOS and Android | Four inherited-text duplicate-submit failures | 8 of 8 pass |
| F9 200, 220 and 221 | Stale list order, lingering friendship lines, and a lingering retry line, as recorded in F9's build | All eight checks pass on the joined head |

## Planted faults

Each F8 and F8b mutant was run alone with Jest caching off. The logs named by the fault labels contain each module's load mark and the failing assertions.

| Fault log | Failed assertions |
| --- | ---: |
| `830-early-return` | 11 |
| `831-no-empty-entry` | 2 |
| `743-836-equal-text-fallback` | 4 |
| `835-close-by-content` | 4 |
| `579-lost-open-message-guard` | 1 |
| `837-failed-writes-after-close` | 1 |
| `838-I1-inherited-draft-not-noted` | 1 |
| `838-X1-call-always-unseen` | 1 |
| `838-L4-snapshot-omits-words` | 1 |
| `761-old-snapshot` | 1 |
| `817-old-call-guard` | 1 |
| `743-retained-submission-key` | 1 |
| `743-retained-session-drafts` | 1 |
| `761-duplicate-send` | 2 |
| `817-call-block-unseen` | 1 |
| `818-block-thanks` | 1 |
| `819-lost-claim` | 1 |

The F9 build records seven caught faults. They cover retaining the stale friendship and retry lines, dropping the refused-send line, omitting the pending read number, numbering pending and confirmed friendships on arrival, and replacing the highest read number. Those seven mutants were run in the F9 build.

## Joined checks

Typecheck and lint passed. All 70 near suites passed with 1,221 tests, including the three slice suites. Jest force-exited a worker during teardown. The full app suite, repo-wide check, and native-device checks were not run.
