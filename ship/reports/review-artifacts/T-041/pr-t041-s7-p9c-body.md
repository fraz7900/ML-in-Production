T-041 S7 P9c: the open points of the card, the texts and P6c

Branch `agent/T-041-s7-p9c-open-points`, on top of P9a (`a4797c88`). The practice screens stay switched off.

## What this brings for users
- Nothing moves "Yes" and "Not now" under a finger. "1 more request" now stands below them. When something above them does change, both wait a second again.
- A finger held down while the card changes no longer answers the next card.
- A screen reader now also says "Connecting" for a second request of the same person, the reason why no yes is possible during another call, and the next card when its words are the same as before.
- Sign-out no longer sends old "End" requests that the server no longer needs.

## Changes
- **2479:** the count of the other requests is below the answers, on one line that is kept also when empty. The first second counts anew when the request, the title, the sentence or the in-call line changes. A late name cannot happen in the runtime (it is settled once per request); the guard covers it all the same.
- **2481:** the card and the text have a key of their own per request and kind, so React makes new buttons.
- **2480:** what was said is remembered per request, separately for the card, the in-call reason and "Connecting". The card now hands `useSpoken(text, number)`. P7a's helper must say `text` each time `number` changes and `text` is not null, also when the words equal the ones before; the same number is the same saying.
- **2461:** sign-out sends an "End" only while the call is younger than the server's 30 seconds and was not reported ended. What sign-out sends itself is sent once; only an "End" already on its way gets one more try. The age counts from the accept (or the first "End"), for all owed calls.
- **2463:** the own state tells its listeners through `notify`. There is no development-only place for swallowed errors in the app, so none was added.
- **2472:** `callUi.ts` takes "The call ended.", "Connecting…" and "End call" from `practiceTexts.ts`; `peerLabel.ts` takes "Someone" from `handleBook.ts`. Nothing is left over for P7a's files that I found in `src`.

## Tests and faults
- First commit: red cases for 2461, 2479, 2480, 2481.
- New cases for 2462, 2471 (every sentence word for word, every refusal) and 2482 (layout, look, first card, hook before the return).
- One existing test was changed: the list of the card's texts now ends with the kept empty line. One was made stricter (sign-out must still be waiting before each of the two "End" answers).
- 32 deliberate faults, all red.

## Results
- Full app: 195 suites, 2832 passed, 10 todo.
- `tsc`, `eslint`, `scripts/check.sh`: pass.

## Limits
- No phone was used: positions of the buttons are checked by the order of the elements and their styles, not measured.
- The held press is checked by the key, not by driving React Native's press handling.
- With very large type on a full card, the in-call line can still move the answers; they then wait a second again.
- Size: 374 changed lines, past the 350 of the brief; about 95 of them are source, the rest tests.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
