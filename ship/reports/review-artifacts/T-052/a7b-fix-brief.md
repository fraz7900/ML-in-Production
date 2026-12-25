# App fixes after the second reviewer's group A7b (F-T-052-251 to 253, 261 to 263, 266, 271 to 273, 281; F-T-053-441)

Results in the main checkout: `data/reviews/t052-e9a-astra-r1.json`, `t052-e9b1-` (FAIL), `t052-e9b2-`, `t052-e9c-`, `t052-e9d-astra-r1.json`, `t053-s2b-astra-r1.json`; reproductions with a real React in `ship/reports/review-artifacts/T-052/astra-a7b/`.

**Two slices by two builders at the same time.** The first commit of each: the reproductions as red tests. App only.

## A7b1: `agent/T-052-a7b1-open-chat` from `f6128ce2` (builder: see my message)
**252 (BLOCKER):** an open chat is asked for anew after every reconnection of the socket and every return to the app, as PROJECT.md says for everything. If the friendship is gone (404, or not in the list of friends any more), the chat closes, its messages and the name leave the memory of the screen, and the person is back at "Friends" with one neutral sentence that fits a deletion, a block, a suspension and a sign-out alike and says none of them. A draft that was being written goes too (say so in the text). A failed read closes nothing. Then look with the same eyes at every other screen that shows something of ANOTHER person while it is open: requests, discovery and an open profile, the panel for a report (a report that is being written must still be sendable: the server takes it), the practice cards. A table in your report: screen, what is read anew, when, what happens when the person is gone.

## A7b2: `agent/T-052-a7b2-deletion-points` from the head of `agent/T-051-a7-fixes`
1. **261 (MAJOR), 262:** every guard against a double tap measures elapsed time (one helper, one clock that no correction of the phone's time can move; what happens when the app sleeps?), and a touch that began inside the guard does not count when it is lifted after it. For ALL places with `CALL_TAP_GUARD_MS`: list them. The tests that expect "a clock set back leaves nothing dead" get an elapsed clock that goes on, in a commit that says why.
2. **271 (MAJOR):** the end of a deletion that nobody knows is shown wherever the person is: also on the suspended screen, also after a call took the screen and is over.
3. **253:** a phone that cannot finish clearing its data does not hide the good news: after a limit the sentence with the date is shown, registration stays shut until the clearing has ended.
4. **266, 273:** what is hidden beneath a cover is not announced, and its half second begins when it is seen.
5. **251:** the words: a report that must be kept is the exception to "a limited time"; the date speaks of profile, chats, calls and requests. Simple words; tell me your sentences.
6. **263:** one stop for each sentence. **272:** "Not now" in one copy of the screen closes the question in the other. **281:** nothing of an ended sign-in stays in the controller. **441:** the explanation for the empty code survives a rebuilt screen.

At most 350 lines each with tests; count before the last ones; past 420 stop with the cut. Checks, commands and the way to finish as in `T-048/a6-fix-brief.md`. Texts `data/pr-t052-a7b1-body.md`, `data/pr-t052-a7b2-body.md`. Open cases: collect while reading, then stop once with options and your recommendation.
