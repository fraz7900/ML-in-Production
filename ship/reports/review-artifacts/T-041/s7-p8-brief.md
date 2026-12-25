# T-041 S7 P8: asking from a profile, and my own state (still behind the switch)

Yaarian is a friends-first calling app. The runtimes of both sides, all texts and the card exist. This slice gives a profile the part "Practice call", from which one person asks another. With `PRACTICE_SCREENS_ENABLED = false` nothing of it is drawn and no request goes out.

**Read:** the plan `t041-s7-screens-design.md` sections 1.1 (first three rows), 1.3, 4, 5 (last two points), 6 row P8, 6.1 row P8, 10; `pr-t041-s7-p4a-body.md` to `-p4c-body.md` (the door `ask`), `pr-t041-s7-p6b2-body.md` (own state); D-407 a, D-250, D-251; `PROJECT.md`, "yaarian" (no random path anywhere). In the code: `screens/ProfileScreen.tsx`, `screens/SettingsScreen.tsx`, `screens/DiscoveryScreen.tsx` and their tests, `viewmodel/practiceTexts.ts`.

**Your folder** stays. **Branch:** new `agent/T-041-s7-p8-asking` from `8194c503`. The builder of P7 works at the moment on `SignedInApp.tsx`, `ui/kit.tsx`, `ui/CallLayer.tsx`, `ui/CallOverlay.tsx`: keep out of these four; what P8 needs there (handing the runtime to the two screens) name in the text, as small as possible; if it cannot wait, stop and tell me.

1. **On a profile,** below the friend request: "Practice call", only if my own state is known and the two of us share a language. The languages both have (one alone is already chosen), the three fixed sentences filled in, "They get this sentence and your handle.", the button "Ask for a practice call" (needs language and sentence). For friends too; the chat gets nothing.
2. **My own state** (1.3): `ready` shows the part; `practice_off` and `email_not_confirmed` show their sentence there and as one line in Settings; unknown, failed or 404 show nothing.
3. **A tap** calls `ask(...)` once with the name from this open profile; a second tap while one is under way does nothing. The microphone question before it comes with P10: leave one named place for it.
4. What an ask answers is shown by the layer (P7b), not here. After an ending the person is back on this profile, with nothing chosen for them and nobody suggested.
5. Never: a list "ready now", "ask somebody else", a countdown, a hint whether the other person can be reached.
6. View model apart from the drawing, as in the neighbours. Screen reader: choices are announced as choices with their state; everything at least 48 high; the largest type scrolls.
7. Tests: row P8 in 6.1 (above all: with the switch off no request goes out and no text exists), one deliberate fault for each promise.

About 260 lines; past 350 tell me; more than 400 stop with the cut. Checks, commands, text (`data/pr-t041-s7-p8-body.md`) and finish as before; the full app run once. Open cases: collect while reading, then stop once with options and your recommendation.
