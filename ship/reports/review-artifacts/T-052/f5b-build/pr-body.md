## Not verified
- Full `@yaarian/mobile` test suite (not run here; left for the orchestrator).
- Real phone, TalkBack/VoiceOver speech, live backend, LiveKit, or native builds.
- Older tests outside `f5App.test.ts` and `f5bApp.test.ts`.
- Backlog items intentionally left untouched: F-T-048-732 = 743, F-T-054-200.

## Summary
Repairs all F5 review findings in scope across T-048, T-052, and T-054 (app only: `projects/yaarian/apps/mobile/src`, 122 insertions / 37 deletions):

- **F-T-048-741 (MAJOR):** `SafetyOutbox.onSent` supports `{ fallback?: boolean }` and passes a single `claim: () => boolean` callback per receipt. Non-fallback panel listeners run before `SignedInApp`'s fallback listener, so a receipt handled by an open `ReportPanel` (after a 30 s timeout or when the same message form is reopened) is thanked once and never replayed after Back.
- **F-T-052-671 = 662 (MAJOR), F-T-054-191, F-T-054-201:** Added sign-in-scoped friend memory (`isKnownFriend`, `rememberFriend`, `forgetFriend`, `canForgetFriend`) beside `asked` in `viewmodel/askedRequests.ts`, cleared in `clearAskedRequests`. `ProfileScreen` derives `losesChat` from `isKnownFriend` instead of local state, shows the neutral connected line instead of "You've sent a request ..." or "Answer under Requests." for known friends, and only forgets the friendship on a newer answered list that omits it.
- **F-T-052-672 = 660 (MAJOR):** Added `reportedMessageIds` (message ids only, never words) to `SafetyOutbox` (`messageReported`, `markMessageReported`), cleared on `close()`. Report-first advice follows the message id: hidden while that message's report is sending and after it succeeds (even after edits, reason changes, or reopening the form), present for other messages and general forms, and restored if the report fails.
- **F-T-048-742:** `SignedInApp` keys `LateReportThanks` by an incrementing receipt id so two consecutive late receipts are each mounted and announced.
- **F-T-048-730:** `LateReportThanks` waits for `CoveredContext` before drawing and speaking, matching `SaidError`.
- **F-T-048-731:** `SignedInApp` clears `reportNotice` on `[tab, chatWith]` only when `thanksShown.current` is true, so a thanks waiting beside an open form survives leaving by a tab and a shown thanks does not return.
- **F-T-052-661:** Split `BlockBack` lines into `BlockLine` components so lines joining an open Block question mount empty on Android and fill in `useEffect`.
- **F-T-054-190:** Tracked `listBlockedRef` in `ProfileScreen` so a failed send does not replace a line already set by a list (such as "They've already asked you...").
- **Tests (F-T-048-733 = 740, F-T-052-663 = 670, F-T-054-192):** First commit added the red reproductions for the three MAJOR findings (9/9 red). Second commit adds the fixes plus tests covering all minor findings and all listed planted faults.

## Checks run
- `npm test -w @yaarian/mobile -- --maxWorkers=2 __tests__/f5bApp.test.ts __tests__/f5App.test.ts __tests__/t033-s3e-answer-limit.test.ts __tests__/t033-s3e-opus-r1.test.ts __tests__/t033-s3e-safety-notice.test.ts`: PASS (154/154).
- `npm run typecheck`: PASS.
- `eslint` on touched files: PASS (0 errors, 0 warnings).

## Fault table (jest `--no-cache --maxWorkers=2`, each proven loaded by console mark and restored)
| Fault | File | Result | Loaded |
|---|---|---|---|
| `d1` | `viewmodel/safetyOutbox.ts` | KILLED | true |
| `d3` | `viewmodel/safetyOutbox.ts` | KILLED | true |
| `d4/equal` | `viewmodel/safetyOutbox.ts` | KILLED | true |
| `d7` | `viewmodel/safetyOutbox.ts` | KILLED | true |
| `b2` | `screens/ProfileScreen.tsx` | KILLED | true |
| `b4/during` | `ui/ReportPanel.tsx` | KILLED | true |
| `b6` | `ui/ReportPanel.tsx` | KILLED | true |
| `b7` | `ui/ReportPanel.tsx` | KILLED | true |
| `n1` | `ui/SaidError.tsx` | KILLED | true |
| `n3/split` | `ui/kit.tsx` | KILLED | true |
| `a7` | `screens/ProfileScreen.tsx` | KILLED | true |
| `a11` | `screens/ProfileScreen.tsx` | KILLED | true |
| `both_thank` | `SignedInApp.tsx` | KILLED | true |
| `none_thank` | `viewmodel/safetyOutbox.ts` | KILLED | true |
| `friend_signout` | `viewmodel/askedRequests.ts` | KILLED | true |
| `friend_older_list` | `viewmodel/askedRequests.ts` | KILLED | true |
| `friend_failed_list` | `screens/ProfileScreen.tsx` | KILLED | true |
| `reported_on_fail` | `ui/ReportPanel.tsx` | KILLED | true |
| `two_receipts_merge` | `SignedInApp.tsx` | KILLED | true |
| `cover_speaks` | `ui/ReportPanel.tsx` | KILLED | true |
| `tab_clears_waiting` | `SignedInApp.tsx` | KILLED | true |
| `list_line_overwritten` | `screens/ProfileScreen.tsx` | KILLED | true |
| `accepted_keeps_asked_you` | `screens/ProfileScreen.tsx` | KILLED | true |
| `fail_clears_success` | `viewmodel/safetyOutbox.ts` | KILLED | true |
| `retry_not_counted` | `viewmodel/safetyOutbox.ts` | KILLED | true |
| `claimThanks_not_reset` | `viewmodel/safetyOutbox.ts` | KILLED | true |

## Commits
1. `4c2253e8` — red reproductions for F-T-048-741, F-T-052-671/662, F-T-052-672/660 (9 failed, 0 passed).
2. `810e7d7b` — product repair and F5b test coverage.
3. Follow-up commit — keep `SentListener` 2-arg signature via `outbox.claimThanks()`, split `reportingMessageIds` (in-flight per attempt) from `reportedMessageIds` (accepted) in `SafetyOutbox` (`attempt`/`settled`/`sent`), plus tests `(a)` and `(b)`.
