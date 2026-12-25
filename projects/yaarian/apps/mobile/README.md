# Yaarian app

## Practice calls: how the parts fit together

One signed-in session has one practice object (`src/practice/practiceScope.ts`), owned by the session scope.

- **Asker:** `PracticeRuntime` over the pure `askMachine`; `askJoiner` takes an accepted request into the call.
- **Asked person:** `AnswerRuntime` over `answerMachine` (the card); `answerJoiner` takes a yes into the call.
- `meeting.ts` puts both on the one call slot and adds the own state (`ownState.ts`: may I use it, and my switch
  "practice requests").
- The call itself belongs to the session's `CallController`, which hears every server event first.
- The server's events are hints. Both sides read the state again when the socket opens and on the foreground.
- `ui/PracticeLayer.tsx` draws the card and the full screens; its words are in `viewmodel/practiceTexts.ts`.

`e2e/practice.e2e.ts` runs two such sessions against a real backend, without media and screens; its head names what it
does not run of the app. It is part of `npm run test:e2e` and needs the local stack.

## Before the switch goes on

`PRACTICE_SCREENS_ENABLED` in `src/calls/rollout.ts` is off, and turning it on is the user's decision (D-478). First:

- everything under "Practice calls: switching them on and off" in `services/backend/README.md` holds, and
- the app sends the microphone: `NATIVE_CAPTURE_ENABLED` in `src/calls/captureConfig.ts` is off too.
