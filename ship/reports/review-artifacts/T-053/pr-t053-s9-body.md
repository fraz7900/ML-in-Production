feat(mobile): a person can say in words what happened when they report somebody (T-053 S9)

## What this brings for users

- Below the categories of the report form there is one field, "What happened? (optional)", with the line "Please do not write names, addresses or phone numbers." It is there wherever the form is: a profile, a chat, a call, and the card of a practice request.
- A count shows when 100 characters or fewer are left. A screen reader is told once, when the field is full.
- What was typed stays through a ring, a failed sending and a change of screen on a call. It is gone after the report was sent, after "Close", and at sign-out.
- If the report is refused while it has words, the form says so and keeps everything.
- The keyboard takes room from the screen instead of lying over "Send report".

## Changes

- `ui/ReportWords.tsx` (new): the field.
- `ui/ReportPanel.tsx`: the text goes out trimmed; empty means no field; the refusal text; on a friend's call the panel scrolls.
- `viewmodel/safetyOutbox.ts`: keeps the words by person, in memory, until they are sent or given up.
- `ui/CallLayer.tsx`, `ui/PracticeReport.tsx`, `ui/PracticeLayer.tsx`: "Close" (and Android's back button on the card's panel) gives the words up.
- `ui/kit.tsx`, `ui/CallOverlay.tsx`, `ui/PracticeReport.tsx`: room for the keyboard. This reaches every screen built on `Screen`, not only the form.

No change in the server or in the shared contract.

## Where the words are kept

In memory only. A report that waits for the network was never written to the phone's storage, and its words are not either.

## Tests

`__tests__/reportWords.test.ts`. No existing test is changed.

## Faults put in on purpose

27, one at a time. Each turns a test red.

## Results

Typecheck and lint clean. Full app suite: 3144 passed, 10 to do, none failed. Jest said once that a worker did not exit cleanly, as in the run before this slice; `--detectOpenHandles` over the new test file reports nothing. `scripts/check.sh` passes.

## Limits

- Not tried on a phone or an emulator. That the keyboard leaves "Send report" free rests on React Native's `KeyboardAvoidingView`; no test can measure it.
- The words are kept by person: typed on a call about somebody, they are also there in the form on that person's profile or chat until they are sent or given up.
- "Back" from a profile or a chat is not "Close": the words are still there when the form about that person is opened again in this session.
- The contract refuses only an empty text or one over 1,000 characters, and the field allows neither. The refusal text is for a server that refuses anyway; a report refused with words in it is taken to be about the words.
- If a sending fails and the person changes the words and sends again with success, the earlier version can still be listed as "may not have been sent". A change of category does the same today.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
