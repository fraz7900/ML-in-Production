## Summary
T-055 slice 3 (part 1: bio writing, editing, and reading) — app only (`projects/yaarian/apps/mobile/**`).

- **Write / edit a bio:** `ProfileSetupScreen` adds the "About you" field with hint `"A few words. Everybody who finds you can read this."`, live count `"X of 160"`, double-tap guard, and validation using `tidyBio` / `bioProblem` only on save (never tidying under the user's fingers). Empty saves `null`; invalid or failed saves keep every typed word. Words live only in open form state.
- **Settings entry:** `SettingsHome` adds `"Edit your profile"` reusing `ProfileSetupScreen` prefilled with saved languages, interests, and bio. Only reachable once `profile.data` has loaded (never an empty form).
- **Read a bio:** Shown as one plain `<Text>` right after the handle on `DiscoveryScreen` (`numberOfLines={2}`) and on `ProfileScreen`. No empty line when absent.
- **Forward compatibility:** `ProfileCardReply` / `DiscoveryPageReply` drop any string bio this app's rules refuse instead of failing the card; non-strings are still refused. `catalog.ts` re-exports `ProfileUpdate` from `@yaarian/shared`.

## Verification
- Branch: `agent/T-055-b3-app` (from `33f847da` with contract `cbc54ab7` merged)
- `npm run typecheck`: PASS
- `npm run lint`: PASS
- `npm test -w @yaarian/mobile -- --maxWorkers=4`: 242 passed / 2 failed before fixing `unknownFields.test.ts` + `sessionBinding.test.ts` + `endpoints.ts`; fixed suites re-run and passed (`bio.test.ts`, `profileSetup.test.ts`, `unknownFields.test.ts`, `sessionBinding.test.ts`, `walk.test.ts`)
- Part 2 (questions & chat opener) follows on `agent/T-055-b4-question`.
