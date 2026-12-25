# T-053 S9, fix pass 1 (words in a report)

Review round 1 at `d9eec346`: FAIL because of F-T-053-41; six MINOR. Findings with corrections: `data/reviews/t053-s9-opus-r1.json`; probes and faults: `ship/reports/review-artifacts/T-053/s9-opus-r1/`.

Branch `agent/T-053-s9b-fixes` from `d9eec346`, about 180 lines, past 260 tell me BEFORE the last tests. **First commit: the reproductions of 41, 42, 43, 44 as failing tests.** Then:

1. **41 (MAJOR):** "Close" on an ended call or a ring empties the words only if they were typed or shown in the call's own form; the same for the panel over the card of a practice request. Look at every "Close" that empties words and write a small table into the text: which button, whose words, when.
2. **42, 45:** the friend's call screen keeps its space at the lower edge when no keyboard is up; the form in a call has room at the largest type, also on Android when the keyboard was up before.
3. **43, decided:** when a newer report about the same person from the same place was sent, an older one that was clearly refused disappears; an older one whose fate is unknown stays, but says "An earlier version may not have been sent." and its "Try again" sends that earlier version only after the person has seen it as such. No report is dropped silently.
4. **44:** a late success says its thanks, also when the form was changed meanwhile; words typed since then stay.
5. **47:** the app's own check says that the text is too long.
6. **46:** tests for the faults that nobody noticed, first the one that shows one person's words in another person's form.

No existing test is weakened. Checks, commands (no heredoc, no `sed`, short single steps), text (`data/pr-t053-s9b-body.md`) and finish as before; the full app run once. The repository is public. Then a fresh reviewer looks at the fixes only (round 2).
