T-041 S7 P8: asking from a profile, and my own state (still switched off)

Branch `agent/T-041-s7-p8-asking`, on top of P5a2 (`8194c503`).

## What this brings for users
Nothing yet: `PRACTICE_SCREENS_ENABLED` stays `false`. Once on:
- A profile has a part "Practice call" below the friend request, when my own state is known and the two of us share a language. I choose a language (one alone is already chosen) and one of the three fixed sentences, and ask that one person.
- If practice calls are not open to me, or my email is not confirmed, the part says so, and Settings says it in one line.
- After asking, nothing stays chosen (a single shared language does). Nothing says whether the person can be reached, and nobody else is suggested.

## Changes
- `viewmodel/practiceAsk.ts`: what the part shows, and the tap. `microphoneFirst` is the one place for P10's microphone question. A second tap while one is under way sends nothing, and neither does an answer that comes after the profile was left.
- `ui/PracticePart.tsx`: the part and the Settings line. Choices are radio buttons with their state; the choices and the button are at least 48 high (its own button, not the kit's). The screen's scroll view takes large type.
- `ProfileScreen` and `DiscoveryScreen`: an optional `practice` prop. `SettingsHome` (`screens/NotYet.tsx`): an optional `practiceOwn` prop. The line is there and not in `SettingsScreen.tsx`, which is parked and cannot be reached.
- With two or more shared languages the sentences appear once one is chosen, since each names it.

## Not yet connected
`SignedInApp.tsx` is not touched. After P7b, two lines pass the session on:
- `<DiscoveryScreen ... practice={practice} />`
- `<SettingsHome onSignOut={onSignOut} practiceOwn={practice?.own ?? null} />`

Until then nothing of this is drawn, also with the switch on.

## Tests and faults
- `practiceAsk.test.ts`, 20 cases. No existing test changed.
- With the switch off: the real scope gives no session, no request goes out, and no text of the part or the line is drawn.
- 24 deliberate faults, all red (one, the missing key per profile, only after its case was tightened).

## Results
- Full app: 197 suites, 2875 passed, 10 todo.
- `tsc`, `eslint`, `scripts/check.sh`: pass.

## Limits
- No phone: height, large type and the screen reader are checked by roles and styles only.
- The answer to an ask is shown by P7b's layer, not here.
- Size: about 210 lines of source and 225 of tests.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
