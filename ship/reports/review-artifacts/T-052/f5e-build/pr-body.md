## Head
`bc70285a` on `agent/T-052-f5e-one-place` (from `74e78f36`; red-test commit `bc42d937`).

## Not verified / not run
- Full `@yaarian/mobile` test suite (not run here; left for the orchestrator).
- Real phone, TalkBack/VoiceOver speech, live backend, LiveKit, or native builds.
- Backlog items untouched: 761, 743, 752, 753 second half, F-T-054-200, 220, 221.

## Diff
Product diff: **59 insertions / 27 deletions** across 2 files (`ReportPanel.tsx` untouched):
- `projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox.ts` (+29/-0): added `thanksSeq`, `waitingThanks: { id: number; said: boolean } | null` (no words, no person), `getWaitingThanks()`, `queueThanks()`, `markThanksSaid(id)`, and `clearThanksIfSaid()` (no-op without publish when nothing changes); cleared in `close()`.
- `projects/yaarian/apps/mobile/src/SignedInApp.tsx` (+30/-27): removed `reportNotice`, `nextReportNotice`, `lastSaidReportId`, `thanksShown`, and `setFormTick`; reads `waitingThanks` and `hasOpenForm` via `useSyncExternalStore` from the current `outbox`; keeps only `shownFor` (`{ outbox, id }`) so a screen that actually said a receipt keeps showing it while a rebuilt screen draws nothing from frame 1; clears said thanks only on an actual `tab`/`chatWith` change (via `prevPlace`) or when a form opens after it was said; keys `LateReportThanks` by `${outboxKey}-${visibleThanks.id}`; waits until `profile.data !== null` before rendering `LateReportThanks` so a rebuilt screen doesn't consume it on the `"Loading…"` screen.

## Red-then-green
- In `bc42d937`: **12/12** F-T-048-780 tests RED (`ios`/`android` × `rebuild`/`403` × `500`/`timeout`/`none`, all `Expected: 1, Received: 0`).
- In `bc70285a`: **17/17** in `f5eApp.test.ts` PASS (the 12 F-T-048-780 tests plus rebuilt-after-said on iOS & Android, two real acceptances, sign-out + new sign-in starting at id 1, and two simultaneously mounted screens of the same sign-in).

## Checks
- `f5eApp.test.ts`, `f5dApp.test.ts`, `f5cApp.test.ts`, `f5bApp.test.ts`, `f5App.test.ts`, `t033-s3e-answer-limit.test.ts`, `t033-s3e-opus-r1.test.ts`, `t033-s3e-safety-notice.test.ts`: **8/8 suites, 200/200 tests PASS**.
- `npm run typecheck`: PASS.
- `eslint` on touched files: PASS (0 errors, 0 warnings).

## Fault table (`jest --no-cache --maxWorkers=2`, each proven `loaded=true` via console mark and restored)
| Fault | File | Result | Loaded |
|---|---|---|---|
| `not_kept_in_outbox` | `viewmodel/safetyOutbox.ts` | KILLED | true |
| `not_marked_said` | `viewmodel/safetyOutbox.ts` | KILLED | true |
| `not_cleared_close` | `viewmodel/safetyOutbox.ts` | KILLED | true |
| `drawn_while_form_open` | `SignedInApp.tsx` | KILLED | true |
| `second_swallowed` | `viewmodel/safetyOutbox.ts` | KILLED | true |
