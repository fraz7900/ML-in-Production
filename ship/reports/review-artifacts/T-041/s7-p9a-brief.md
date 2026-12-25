# T-041 S7 P7t and P9a: all texts, and the card of the person who is asked (still behind the switch)

Two slices, one after the other, in your folder. The builder of the first screens (P7) waits for its account until 21:20; to keep out of each other's way you do NOT touch `SignedInApp.tsx`, `ui/kit.tsx`, `ui/CallLayer.tsx`, `ui/CallOverlay.tsx`.

**Read:** the plan `t041-s7-screens-design.md`: sections 1.2, 1.3, 3 ("What lies on top of what"), **4 whole**, 6 rows P7, P8, P9, 6.1 rows P7 and P9, **10 whole** (also "The first screens"); D-407 a, D-469 (12a), D-477 (14a); `surface.test.ts`; how the app draws and tests a panel today (`ui/SafetyPanel`, `ui/ReportPanel`, `reactShim.ts`, `uiHarness.ts`).

## P7t, the texts (branch `agent/T-041-s7-p7t-texts` from `429e3a63`, about 150 lines)
`viewmodel/practiceTexts.ts`: **every** text of section 4 and of 1.1 to 1.3, word for word, as functions with the name, language, sentence or minutes that they need; the language names (eight codes, an unknown code stays as it is); `errorText.ts` takes its five from there. "Someone" as the fallback, never "Your friend". A test that holds the user's three sentences letter by letter, that no text says "declined", "offline" or "busy" about somebody except the one allowed sentence, and that the same text comes for shown and held.

## P9a, the card (branch `agent/T-041-s7-p9a-card` on top, about 330 lines, past 400 stop with the cut)
`ui/PracticeCard.tsx` with its small view model, driven only by the snapshot and the door of `AnswerRuntime` (P6): 
1. "{name} asks for a practice call", the sentence, "Yes, start the call", "Not now", "Report or block" (only the button and a callback; the panel comes with P10), "1 more request".
2. Each tap carries the id of the request that the card was drawn for; both buttons do nothing in the first second of a card, also when it comes back after a call; never replaced under a finger.
3. The card covers at most 60 % of the height, scrolls inside, the two buttons stay visible, below each other at the largest type, at least 48 high; safe area at the top; the app below stays usable.
4. A text ("This request is no longer open." and the others) with "Close"; "Connecting to {name}…" with "Cancel" as a full screen.
5. Spoken once when it comes, focus not moved (the helper `useSpoken` comes with P7a: use a small port that P9b connects, and say so).
P9b (its place in the layer) comes after P7.
Tests: rows P9 in 6.1, one deliberate fault for each promise.

Checks, commands (no heredoc, no `sed`, short single steps), texts (`data/pr-t041-s7-p7t-body.md`, `-p9a-body.md`) and finish as before; the full app run once at P9a's head. Open cases: collect while reading, then stop once with your recommendation.
