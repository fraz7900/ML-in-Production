# PR #76 Opus second review: fail-first and check evidence (head 6bc5e81, base df35162)

Fail-first: from projects/yaarian, with apps/mobile/src/api/client.ts replaced by its 31d0f4a version (equal to df35162),
then restored with `git show HEAD:...` (worktree clean afterwards):

    cd apps/mobile && npx jest --verbose __tests__/apiClient.test.ts -t "call settings"

- at 31d0f4a: `Tests: 2 failed, 17 skipped, 2 passed` (both failures: `Rejected to value: [ApiError: invalid_response]`,
  i.e. the versioned GET reply and the versioned PUT reply; the unversioned PUT and the "revision in PUT input"
  rejection pass, as expected since CallSettings == CallSettingsUpdate on the base)
- at 6bc5e81: `Tests: 17 skipped, 4 passed`

Full checks at 6bc5e81 after `npm ci --ignore-scripts`: `npm run typecheck` exit 0, `npm run lint` exit 0,
`npm run test:m1` exit 0 (shared 229 passed; backend 111 passed; mobile 30 suites, 250 passed, 15 todo).

Diff scope: 2 files (client.ts +7/-6, apiClient.test.ts +26), no test deleted or weakened, no dependency or lockfile change.
