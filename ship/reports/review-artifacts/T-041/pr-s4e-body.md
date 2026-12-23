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
- A token refused with 403 `not_accepted` now reads "The call ended."
- The status line is now a polite live region (`CallOverlay.tsx`). No call state was announced before.
- Calls and `NATIVE_CAPTURE_ENABLED` stay off. No server, `packages/shared` or package change.

## Open points
- If LiveKit removes our phone before `call.ended` arrives, the app shows "The call lost its connection." Which comes first is not measured.
- The app still ends a call on any reconnect of our own room, so nothing is carried over a reconnect.
- The live region is Android only; iOS announces nothing. Not tried with a screen reader on a phone.
- A person who is not in the friend list reads as "Your friend" (matters once practice calls have screens).

## Test plan
- [x] `npm run typecheck`, `npm run lint`
- [x] mobile jest (2 workers): 119 suites, 1578 passed, 10 todo
- [x] `bash scripts/check.sh`
- [x] 12 single faults put into the new code one at a time, each turns a new test red
- [ ] Real phones and a real LiveKit

🤖 Generated with [Claude Code](https://claude.com/claude-code)
