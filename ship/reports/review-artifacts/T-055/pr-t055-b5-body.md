## Summary (T-055 b5)

Merged repaired contract `78f44b52` (`agent/T-055-0-contract`) plainly into `agent/T-055-b5-app-fixes` (base `4d1a5fa8`), built `@yaarian/shared`, and fixed the findings from `t055-b3-opus-r1` and `t055-b4-opus-r1`:

1. **F-T-055-16 & 17 (MAJOR):**
   - `ProfileCardReply` now uses the contract's `ProfileCard` directly (`StoredBio`, no `readableBio` dropping).
   - `SignedInApp` reads `GET /v1/me/profile` fresh when `"Edit your profile"` opens and renders `ProfileSetupScreen` only after it arrives (showing `WaitScreen` with `"Try again"` while loading or on error).
   - `ProfileSetupScreen` tracks `bioChanged` and `buildProfileUpdate(..., bioChanged)` sends `bio` only when the person changed the field, so editing languages/interests never restores an emptied bio or erases one refused by today's rules. The saved bio stands in the field as-is and is validated only if changed.
2. **F-T-055-31 (MAJOR):**
   - `ReadableFriendship` tolerates an unknown `opener` (becomes no opener instead of failing `GET /v1/friendships`), using a strict inner schema so `serverData.ts` strips unknown keys cleanly.
   - `ApiClient.sendFriendRequest` and `ApiClient.actOnFriendRequest` now parse with `ReadableFriendRequest` (and `RequestsScreen.onAcceptedQuestion` accepts `ReadableFriendRequest`).
   - `serverEvents.ts` tolerates an unknown `introPromptId` on `friend.request.received` / `.updated` while still validating `v`, `eventId`, `occurredAt`, `type`, and `ReadableFriendRequest` strictly.
3. **F-T-055-18:** While saving, `Field` has `editable={!busy}` and `Chip` has `disabled={busy}`; `onSaved` closes only the edit session that started the save (`editSession`). `"Back"` or switching tabs with unsaved changes asks `"Your changes are not saved."` (`"Keep editing"` first, `"Leave"`).
4. **F-T-055-19, 20, 21:** Non-catalog saved languages/interests render as selected chips so they can be removed, and `save()` never returns in silence; `useSpoken(error)` announces errors on iOS (added to `a7Fixes.test.ts`); `bioCountText` counts `bioLength(tidyBio(raw))`.
5. **F-T-055-22 & point 8:** Added `"In their own words"` before the bio on `ProfileScreen` and `DiscoveryScreen`; updated `BIO_FIELD_HINT` to `"A few words. Everybody who finds you can read this. Please leave out your full name and where you live."`.
6. **F-T-055-32:** `acceptedQuestion` no longer overwrites an already-loaded friends list with an un-ordered `api.listFriends()` result; it only appends the newly accepted friendship if not yet present.
7. **F-T-055-23 & 33:** `test-support/realApp/world.ts` now keeps `bio` when the key is missing on `PUT /v1/me/profile`. Extra `questionGuards.test.ts` rewrite (`noNavGuard`, `noCoverGuard`, `sendsHello`, `helloLandsToo`, `placeholderUnchecked`, `saveStaysLocked`) was left out of this PR to keep the diff inside the 480-line cap; ready as a follow-up test-only slice.

## Faults / reproductions checked

| Finding | Test that went red before fix |
|---|---|
| F-T-055-16 (old bio sent on interest change) | `b5Fixes.test.ts`: `16: changing an interest does not restore a bio emptied on the server` |
| F-T-055-17 (refused bio dropped & erased) | `b5Fixes.test.ts`: `17: a saved bio refused by today's rules is shown as-is and not erased by saving an interest` |
| F-T-055-31a (unknown opener breaks friends list) | `b5Fixes.test.ts`: `31a: one friend with an unknown opener does not hide the friends list` |
| F-T-055-31b (unknown prompt fails Accept) | `b5Fixes.test.ts`: `31b: accepting a request with an unknown prompt id succeeds with no error` |
| F-T-055-18 (fields editable during save / late reply closes newer form) | `b5Fixes.test.ts`: `18: saving disables fields and its late reply does not close a newer edit form` |
| F-T-055-32 (late friends list closes live chat) | `b5Fixes.test.ts`: `32: an older late friends list does not close a newer accepted chat` |

## Verification

- Red reproductions committed first (`ef598c4f`, 6/6 failed for the exact expected reasons).
- `npm run typecheck && npm run lint && npm test -w @yaarian/mobile -- --maxWorkers=4` — PASS (256/256 suites, 3804 passed, 10 todo).
- `env LOOK_BOOK=1 npm test -w @yaarian/mobile -- lookWalk` — PASS (3/3 suites, 23 passed).
- `bash scripts/check.sh` — PASS.

Not verified: real device (VoiceOver, RTL, font scaling), live server/DB, and the deferred `questionGuards.test.ts` rewrite (point 7).
