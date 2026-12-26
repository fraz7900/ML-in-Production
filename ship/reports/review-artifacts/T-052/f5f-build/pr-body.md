## Head
`225f145f` on `agent/T-052-f5f-thanks-line` (from `bc70285a`; red-test commit `771a6e94`).

## Not verified / not run
- Full `@yaarian/mobile` test suite (not run here; left for the orchestrator).
- Real phone, TalkBack/VoiceOver speech, live backend, LiveKit, or native builds.

## Diff
Product diff: **4 insertions / 4 deletions** in `projects/yaarian/apps/mobile/src/SignedInApp.tsx` (`safetyOutbox.ts` and `ReportPanel.tsx` untouched):
- Imported `Fragment` from `react`.
- Removed `profile.data === null ||` so `LateReportThanks` renders on the waiting and setup screens too.
- Wrapped `banner` in `<Fragment key="banner">` across all four branches (setup, waiting, chat, tabs) so the thanks line keeps its instance when the waiting screen yields to tabs.

## Red-then-green
- In `771a6e94`: **10/10** F-T-048-790 tests RED (`ios`/`android` × `rebuild`/`403` × `500`/`held` + `setup 404` `ios`/`android`, all `Expected: 1, Received: 0`); fast profile load (`ios`/`android`) and `tab`/`openChat`/`leaveChat` clear checks PASS (5/5).
- In `225f145f`: **15/15** in `f5fApp.test.ts` PASS.

## Checks
- `f5fApp.test.ts`: **17/17 PASS** (including waiting -> setup (404) -> saved profile -> tabs on iOS and Android).
- `f5eApp.test.ts`, `f5dApp.test.ts`, `f5cApp.test.ts`, `f5bApp.test.ts`, `f5App.test.ts`, `t033-s3e-answer-limit.test.ts`, `t033-s3e-opus-r1.test.ts`, `t033-s3e-safety-notice.test.ts`: **8/8 suites, 200/200 PASS** (unchanged at `225f145f`).
- `npm run typecheck`: PASS.
- `eslint` on touched files: PASS (0 errors, 0 warnings).

## Fault table (`jest --no-cache --maxWorkers=2`, each proven `loaded=true` via console mark and restored)
| Fault | File | Result | Loaded |
|---|---|---|---|
| `condition_back` | `SignedInApp.tsx` | KILLED | true |
| `key_missing_waiting` | `SignedInApp.tsx` | KILLED | true |
| `key_missing_tabs` | `SignedInApp.tsx` | KILLED | true |
| `not_marked_said` | `viewmodel/safetyOutbox.ts` | KILLED | true |
| `key_missing_setup` | `SignedInApp.tsx` | KILLED | true |
| `key_missing_chat` | `SignedInApp.tsx` | SURVIVED | true |

Why `key_missing_chat` survived:
- `key_missing_chat`: entering or leaving `chatWith !== null` changes `chatWith`, which triggers `outbox.clearThanksIfSaid()` via `prevPlace`, so a said thanks never persists across a chat <-> tabs transition.
