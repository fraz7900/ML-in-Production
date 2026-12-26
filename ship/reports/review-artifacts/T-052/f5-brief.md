# F5: five small app points, then the true sentences about erasing (T-048, T-052, T-054)

Part of: the app for the first small test (`docs/project-map.md`). New branch `agent/T-052-f5-app-sentences` from `652270b8902dd593a2d528c4d9c0e8050e958a21` (A7u, head of `agent/T-051-app-last5`). Decided: D-562 (question 55 (a)); the sentences in `e6-design.md` section 7 beside this file (questions 40 to 42). Results, read only, in the main checkout `/home/fraz79/projects/paseo-trial-repo`: `data/reviews/t0{48,54}-a7u-{astra,opus,opus-corrected}.json`; reproductions `ship/reports/review-artifacts/T-051/a7u-o/` and `a7u-s/`. Read `PROJECT.md`, `docs/lessons.md` Parts C and D, D-549, `docs/client-sync.md` sections 1 and 5.

**Part 1, the five points (first commit: the reviewers' reproductions as red tests, unchanged where they can stand in the suite)**

| Id | What must be true |
|---|---|
| F-T-048-579, rest (MAJOR) | `viewmodel/safetyOutbox.ts`: a place whose words were erased no longer owns any kept text. The tie between a place and a text belongs to that draft, not to equal words: typed on the practice card, erased there, the same words typed in another report about the same person: closing the card leaves the other one and the fallback text alone. Red test: `a7u-s`, `q/empty.test.ts` |
| F-T-054-73, rest (MAJOR) | To whom a hello was sent is remembered for the whole sign-in, also through a suspension that is lifted in the same sign-in: it hangs on something that stays the same through it, not on the API client, which is made new. It is empty after sign-out and for another sign-in. A send that a suspension or sign-out cut off writes nothing into it. Red test: `a7u-s`, `o/lift.test.ts` |
| F-T-048-710 | The late thanks is said once: read with no form open, it does not come back when a later form closes. One that came while a form was open is still said after the form closes, and spoken |
| F-T-054-170 | A list that names my request since the tap outweighs the failure of the send: no second hello, neither now nor at the next visit |
| F-T-054-147, rest | No hello to a friend, whichever of the two sent the request that was accepted; also while the list loads and after a conflict |

**Part 2, the sentences (second commit)**

- `viewmodel/deletionTexts.ts` says before and after deleting word for word what section 7 says (sentences 1 to 5, "Afterwards", with the server's date in the phone's language). Each sentence stays an element of its own on the screen, so that a screen reader stops at each. No number of days in the app besides these agreed words.
- The question before a block (`viewmodel/block.ts` and where it is drawn): "Your chat disappears for both of you and is erased within 3 days. If you want to report a message, do that first." It stands beside what is said there today; what is then said twice goes out. It is shown only where there is a chat to lose: a friend. If the place does not know whether the person is a friend, stop and ask me.
- "This phone already has an account ..." (`accountTexts.ts`) and every other sentence that says what is erased or when is compared with section 7. Send me a list: sentence, place, true or not. Change none of them by yourself.
- Small phone, big letters (200 %), the four looks: nothing cut off, the two buttons can be reached. Follow the tests that exist for these screens.
- The comment in `packages/shared/src/deletion.ts` is mine (interface lock). Do not touch `packages/shared`.

Older tests that hold the old sentences may be changed in Part 2: only the words, each named in the report with old and new. No other older test is changed without my yes.

**Faults, one by one,** jest's cache off, proven loaded, taken back, in a table: the tie not ended on erasing; the memory hung on the client again; the memory not emptied at sign-out; the thanks not emptied when read; a failure forgets in spite of the list; `accepted` looked at in one direction only; the server's date left out; the block sentence shown to somebody who is no friend.
**Size:** about 60 product lines for Part 1, about 60 for Part 2; past 170 stop with a cut.
**Checks:** touched tests, `npm run typecheck`, lint of touched files. The full run is mine. One test run at a time, 2 workers.
**Rules:** plain short commands: no heredoc, no `sed` or `perl` edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; a dcg block: stop, report the code and the command, find no other way. No fetch, install, container, PR, push to `main` or force push. Public repository: no personal, cost or tester details. Push only `origin agent/T-052-f5-app-sentences`. PR text `data/pr-t052-f5-body.md`, "not verified" first. Your own co-author trailer.
Read-back first (five lines: goal; larger feature; what it must not touch; what depends on it; what you do not know), then wait for "go".
