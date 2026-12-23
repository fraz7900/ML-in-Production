# T-041 S4e: what the app says when the other person is not in the call

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Branch `agent/T-041-s4e-waiting-words`, checked out in the current folder, created from `origin/main` (`8b8ba26e`); packages installed, shared code built. App only (`projects/yaarian/apps/mobile`).
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`): the design `ship/reports/review-artifacts/T-041/t041-s4-rooms.md`, sections **10 and 11** and the S4e tests in section 8; D-300, **D-302** in `ship/decisions.md`; `docs/project-map.md`; `projects/yaarian/apps/mobile/docs/call-lifecycle.md`.

## What it is for
The server will end a call after 30 seconds with only one person in it (S4d, being built in another branch). Today the app shows "On a call with X" although X is not there, and then the call ends without a reason. The user has decided the words (D-302).

| When | Text (X = the other person's handle) |
|---|---|
| own room connected, X has not been there yet | "Waiting for X…" |
| X was there and has been gone for 2 s | "X is not connected. Waiting…" |
| the call ends by itself after at least 20 s of such waiting | "X is not connected. The call ended." |
| any other end | as today: "The call ended." |

No number of seconds in any text. A block and a hang-up must look the same to the other person: that is why the third text needs 20 s of waiting.

## Build (section 10 is exact)
1. The media layer tells whether somebody else is in the room and reports a change: read `room.remoteParticipants` once on connecting (the library fires no event for people who are already there), then `participantConnected` and `participantDisconnected`. After a reconnect of the own room: read again.
2. `MediaState` and `CallSnapshot` get one field; the controller keeps the two times (2 s, 20 s) on the clock that it already uses, with its own timers cleared at the end of a call; one new `EndedReason`.
3. `tokenProvider.ts`: a 403 `not_accepted` reads "The call ended."
4. `callUi.ts`: the texts. Screen readers: a change of the text is announced as the other states of a call are.

Files as listed in section 10. `sdkMediaRoom.ts` is also changed by PR #201 (one small place): keep your change there small and apart from the publishing code.

## Tests first (section 8, S4e)
Each text at its time; X already in the room when we connect; X gone for under 2 s: no change; X back after a while: "On a call with X" again; a block after 1 s and a hang-up give the same text; the own connection breaks (that is not "X is not connected": keep today's reconnect text); no text names a number; nothing left running after the end.

## Limits
- About 200 lines (70 + 130). Calls and `NATIVE_CAPTURE_ENABLED` stay off. Not in this slice: the server, `packages/shared/**`, new screens, packages.
- Checks: typecheck, lint, mobile tests, `bash scripts/check.sh`; at most 2 workers. Push once, when all is green; no pull request (D-308); its text into `data/pr-s4e-body.md`.
- So that the guard dcg can judge your commands (D-331): new scratch files with the Write tool, full paths, short plain commands; no heredoc, no variable in a redirect, no `rm` or `mv`. A blocked command: that step ends and you tell me the code; a blocked git command: you WAIT. No `git fetch`, no install. Leave the data of earlier reviewers alone. Nobody pushes to `main`.

Finish with a short message: head, lines, what each test proves, results, open points.
