## Head
`b9eda018` on `agent/T-052-f5c-thanks-once` (from `998c7bee`; red-test commit `6439f922`).

## Not verified / not run
- Full `@yaarian/mobile` test suite (not run here; left for the orchestrator).
- Real phone, TalkBack/VoiceOver speech, live backend, LiveKit, or native builds.
- Backlog items left untouched: 752, second half of 753, 743, F-T-054-200, 220, 221, and in-time answers under a cover.

## What changed
- `projects/yaarian/apps/mobile/src/ui/ReportPanel.tsx`:
  - **F-T-048-750:** In both `onSent` branches, when `covered()` is true the form does not call `outbox.claimThanks()`. It calls `quietLateThanks(request)` which clears the old failure line (`put(request.kind, NO_LINE)`), updates `sentSnapshot`, and closes the form under the same conditions as before.
  - **F-T-048-751 & 753 (first half):** `LateReportThanks` accepts `id`, `alreadySaid`, and `onSaid`. When `alreadySaid` is true at mount it draws and speaks nothing. When `!saidAtMount && !hidden`, it sets `shown = true`, calls `onSaid?.(id)`, and speaks once.
- `projects/yaarian/apps/mobile/src/SignedInApp.tsx`:
  - **F-T-048-751 & 753 (first half):** Tracks `lastSaidReportId = useRef<number | null>(null)`. Sets both `lastSaidReportId.current = id` and `thanksShown.current = true` inside `onSaid`, so a receipt waiting under a cover is not marked shown until it actually stands uncovered, and remounting the line for an already-said id is silent.
- `projects/yaarian/apps/mobile/__tests__/f5cApp.test.ts`: Red-then-green reproductions for 750, 751, 753 (first half), covered profile form clear/close checks, and the three F-T-052-700 tests (`f12`, `m11`, `f10`).

Product diff: 49 insertions / 11 deletions across 2 files.

## Red-then-green
All 7 in `6439f922` were red, then green in `b9eda018`:
- `F-T-048-750: late thanks under cover (ios, failed line up)` (expected 1, received 0 -> PASS)
- `F-T-048-750: late thanks under cover (ios, form opened again)` (expected 1, received 0 -> PASS)
- `F-T-048-750: late thanks under cover (android, failed line up)` (expected 1, received 0 -> PASS)
- `F-T-048-750: late thanks under cover (android, form opened again)` (expected 1, received 0 -> PASS)
- `F-T-048-751: already-said thanks is not spoken again on iOS (chat by Back)` (expected 1, received 2 -> PASS)
- `F-T-048-751: already-said thanks is not spoken again on iOS (open chat)` (expected 1, received 2 -> PASS)
- `F-T-048-753: thanks waiting under a cover survives the chat closing beneath it` (expected 1, received 0 -> PASS)

## Checks
- `npm test -w @yaarian/mobile -- --maxWorkers=2 __tests__/f5cApp.test.ts __tests__/f5bApp.test.ts __tests__/f5App.test.ts __tests__/t033-s3e-answer-limit.test.ts __tests__/t033-s3e-opus-r1.test.ts __tests__/t033-s3e-safety-notice.test.ts`: PASS (6/6 suites, 165/165 tests).
- `npm run typecheck`: PASS.
- `eslint` on touched files: PASS (0 errors, 0 warnings).

## Fault table (`jest --no-cache --maxWorkers=2`, each proven `loaded=true` via console mark and restored)
| Fault | File | Result | Loaded |
|---|---|---|---|
| `(a) covered_claims` | `ui/ReportPanel.tsx` | KILLED | true |
| `(b) covered_keeps_fail` | `ui/ReportPanel.tsx` | KILLED | true |
| `(c) covered_no_close` | `ui/ReportPanel.tsx` | KILLED | true |
| `(d) said_id_not_kept` | `SignedInApp.tsx` | KILLED | true |
| `(e) all_count_as_said` | `SignedInApp.tsx` | KILLED | true |
| `(f) shown_under_cover` | `ui/ReportPanel.tsx` | KILLED | true |
| `(g) uncovered_no_claim` | `ui/ReportPanel.tsx` | KILLED | true |
| `700/f12 everyone_friend` | `viewmodel/askedRequests.ts` | KILLED | true |
| `700/m11 no_intime_mark` | `viewmodel/safetyOutbox.ts` | KILLED | true |
| `700/f10 suspend_clears` | `SignedInApp.tsx` | KILLED | true |
