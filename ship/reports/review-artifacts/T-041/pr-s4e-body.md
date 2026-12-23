feat(yaarian): T-041 S4e say when the other person is not in the call

App only. The server will end a call after 30 s with one person in it (S4d); this is what the app says (D-302).

| When (X = the other person's handle) | Text |
|---|---|
| our room connected, X has not been there yet | "Waiting for X…" |
| X was there and has been gone for 2 s | "X is not connected. Waiting…" |
| the call ends by itself after at least 20 s of that waiting | "X is not connected. The call ended." |
| any other end | "The call ended." and the other fixed texts, as before |

- The media layer reads `room.remoteParticipants` and listens for `participantConnected` / `participantDisconnected`.
- The 20 s run from the moment X was first absent and cover both waiting texts. A return starts them again.
- Only an end learned from the server (event or read) can name X. Our own hang-up, block or sign-out never does.
- A token refused with any 403 now reads "The call ended.", so a block (`not_friends`) and a hang-up (`not_accepted`) look the same while the token is being fetched (F-T-041-781).
- The status line is now a polite live region (`CallOverlay.tsx`). No call state was announced before.
- Calls and `NATIVE_CAPTURE_ENABLED` stay off. No server, `packages/shared` or package change.

## Open points
- The app's 20 s and the server's 30 s start at different moments, so the third text can be missed; then the plain one is shown (F-T-041-783).
- For the logged test with a real LiveKit (F-T-041-782): does `call.ended` arrive before LiveKit removes our phone? If the removal comes first, the app shows "The call lost its connection." Not measured.
- The app still ends a call on any reconnect of our own room, so nothing is carried over a reconnect.
- The live region works on Android only; iOS announces nothing (it belongs to the screens of practice calls). Not tried with a screen reader on a phone.
- A person who is not in the friend list reads as "Your friend" (matters once practice calls have screens).

## Test plan
- [x] `npm run typecheck`, `npm run lint`
- [x] mobile jest (2 workers): 120 suites, 1598 passed, 10 todo
- [x] `bash scripts/check.sh`
- [x] 12 single faults put into the new code one at a time, each turns a new test red
- [ ] Real phones and a real LiveKit

🤖 Generated with [Claude Code](https://claude.com/claude-code)


## Reviews and changed tests (orchestrator)
- Two rounds with fresh Opus reviewers (FAIL at 1761dbf9 with F-T-041-781; PASS at 5c6cf724), one fix pass; Astra: see the ledger.
- Existing tests changed: fixtures got the new field `peerPresent` (callControllerP2Fix92b, callUi, connectedPredicate, liveKitMedia, p2-astra-92, p2-r2-astra-92, sdkMediaRoom); in tokenProvider.test.ts the row "403 blocked ends as a lost connection" is gone, because every 403 now reads "The call ended."; the new test covers that code.
- Open and MINOR: 782, 783, 784 (iOS needs its own announcement), 821 (after a hang-up the token route waits for the room clean-up, after a block it does not; with a very slow clean-up and no event the texts can differ) and 822 (the name can turn into "Your friend" after a block). 821 and 822 belong to S5 with D-345.
