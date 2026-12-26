# T-054 L2: the look of the screens around the app

Branch: `agent/T-054-l2-around` (from `38f473bd`).

## Changes
- **One main button per screen:**
  - `ConfirmScreen.tsx`: `keepLabel` is now `secondary` (plain coral, stays first in reading order); `goLabel` stays `danger` (filled red) for irreversible last steps (existing account, sign-out question, storage give-up).
  - `DeleteScreen.tsx`: `KEEP_ACCOUNT` / `NOT_NOW_INSTEAD` is now `secondary` (plain coral, first); `DELETE_FOR_GOOD` stays `danger` (filled red).
  - `ProfileSetupScreen.tsx`: "Sign out on this phone" changed from `danger` to `secondary` (only change in this file to minimise merge conflict with T-055).
  - `NotYet.tsx` (`SettingsHome`): wrapped existing settings content in `Tile` (no invented headings); "Sign out on this phone" changed from `danger` to `secondary`; "Delete my account" stays `link`. (`SettingsScreen.tsx` left untouched as parked.)
  - `SignedInApp.tsx` (`WaitScreen`): "Sign out on this phone" changed from `danger` to `secondary`.
- **Disabled buttons (`ui/kit.tsx`, `lookTheme.test.ts`):** removed `opacity: 0.4`. Filled disabled buttons use `tint` ground + 1px `fieldEdge` border + `greyText` label (contrast 4.57 light / 6.05 dark, edge 3.12 light / 3.22 dark); plain disabled buttons use `transparent` + `greyText` (5.15 light / 8.36 dark). Added pairs to `lookTheme.test.ts`.
- **Field (`ui/kit.tsx`):** `textAlignVertical="center"` and focus border colour `action` (keeping `borderWidth: 1` so nothing jumps); forwards `onFocus`/`onBlur`.
- **Registration checkboxes (`ui/kit.tsx`, `RegisterScreen.tsx`):** added `CheckRow` (real box with `✓` tick when checked, `minHeight: TOUCH_HEIGHT`, whole line tappable, `accessibilityRole="checkbox"` and `accessibilityState={{ checked, disabled }}`). Replaced the two `Switch` rows in `RegisterScreen.tsx`.
- **Spacing (`ui/kit.tsx`):** `Screen.body` gap set to `space.large` (24 between groups); `Tile` gap set to `space.medium` (16 inside a group).
- **Tests:** renamed `lookDebug.test.ts` -> `lookWalkFaults.test.ts` with `git mv`. Added `lookAround.test.ts` (disabled buttons, field focus/centering, checkboxes, button kinds, 2x font scaling / scrollability). Updated 5 registration test drivers (`existingAccount`, `invitationCode`, `s5cPoints`, `h11bPoints`, `walk.test.ts`) from `Switch`/`onValueChange` to `CheckRow`/`onChange`/`onPress`, and `invitationCode.test.ts` line 133 to mount `Field` with `mountShimmed` (because `Field` now uses `useState`). No test expectations changed.

## Checks
- `npm run build:shared` — pass
- `npm run typecheck` — pass
- `npm run lint` — pass
- `npm test -w @yaarian/mobile -- --maxWorkers=4` — 249 suites, 3,733 passed, 10 todo
- `env LOOK_BOOK=1 npm test -w @yaarian/mobile -- lookWalk` — pass (`data/look-a/book.html` generated, not committed)
- `bash scripts/check.sh` — pass
