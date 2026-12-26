## Summary
T-055 slice 3 (part 2: "Ask a question" friend requests and chat opener) — app only (`projects/yaarian/apps/mobile/**`), stacked on `agent/T-055-b3-app`.

- **Ask a question:** `ProfileScreen` adds `"Ask a question"` beside `"Send friend request"`, listing the 10 `INTRO_PROMPTS` with `kind: "question"`. Choosing one and tapping `"Send"` sends an ordinary friend request with double-tap guard.
- **Hide `voice_later`:** While `CALL_START_ENABLED` is `false`, `helloChoices` omits `voice_later`.
- **Unknown prompt IDs:** `FriendRequestList` uses `ReadableFriendRequest` so an unknown string `introPromptId` from a later server never rejects/empties the list (strict placeholder checks remain for all known prompt IDs). Rendered via `safeIntroText` as `"Would like to connect"`.
- **Accepting a question:** `RequestsScreen` calls `onAcceptedQuestion` (with double-tap guard). `SignedInApp` reloads friendships and opens the new chat only if the user is still on Requests, nothing covers the app, and no later navigation occurred; a failed friendship read leaves the screen as-is with no error about acceptance.
- **Chat opener:** `ChatScreen` renders `openerLine(friendship, me)` (`"You asked: ..."` or `"<friendHandle> asked: ..."`) above the first message as plain `<Text>` — not a message, no timestamp, no report button.

## Verification
- Branch: `agent/T-055-b4-question` (from `agent/T-055-b3-app` at `333bda0e`)
- `npm run typecheck`, `npm run lint`, `npm test -w @yaarian/mobile -- --maxWorkers=4`, and `bash scripts/check.sh` run on this branch.
