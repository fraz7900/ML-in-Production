## Head
`74e78f36` on `agent/T-052-f5d-one-receipt` (from `881de509`; red-test commit `808f0fab`).

## Not verified / not run
- Full `@yaarian/mobile` test suite (not run here; left for the orchestrator).
- Real phone, TalkBack/VoiceOver speech, live backend, LiveKit, or native builds.
- Backlog items untouched: 761, 752, 753 second half, 743, F-T-054-200, 220, 221.

## Diff
`projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox.ts`: 2 insertions / 1 deletion (one comment line + `this.sent(request, accepted || request.kind === "block")` in `sendAgain`).

`projects/yaarian/apps/mobile/__tests__/f5dApp.test.ts`: red-then-green reproductions for F-T-048-760 (iOS/Android × with/without words × 500/timeout), extra `(a)` open form (in front & covered), extra `(b)` two real 204 acceptances, Block `deliveredAfter` (`unseen = true`), F-T-048-762 (`words`, `reason`, `none`), and F-T-052-700/`m11_onlyUnseen` (`!unseen`).

## Red-then-green
- In `808f0fab`: 8/8 failed `Try again` tests RED (all `Expected: 1, Received: 2` on iOS announcements and Android `kit.Notice` empty-to-filled transitions); `(a)` (both `covered=false` and `covered=true`) and `(b)` (two real 204s) PASS.
- In `74e78f36`: all 16/16 tests in `f5dApp.test.ts` PASS.

## Checks
- `f5dApp.test.ts`: PASS (16/16 after fixing the Block test's first `block.applied` expectation from `true` to `false`).
- `f5cApp.test.ts`, `f5bApp.test.ts`, `f5App.test.ts`, `t033-s3e-answer-limit.test.ts`, `t033-s3e-opus-r1.test.ts`, `t033-s3e-safety-notice.test.ts`: PASS (167/167, run unchanged).
- `npm run typecheck`: PASS.
- `eslint` on touched files: PASS (0 errors, 0 warnings).

## Fault table (`jest --no-cache --maxWorkers=2`, each proven `loaded=true` via console mark and restored)
| Fault | File | Result | Loaded |
|---|---|---|---|
| `old_line_back` | `viewmodel/safetyOutbox.ts` | KILLED | true |
| `block_unseen_false` | `viewmodel/safetyOutbox.ts` | KILLED | true |
| `two_204_as_one` | `viewmodel/safetyOutbox.ts` | KILLED | true |
| `762_snapshotSkip` | `ui/ReportPanel.tsx` | KILLED | true |
| `700_m11_onlyUnseen` | `viewmodel/safetyOutbox.ts` | KILLED | true |
