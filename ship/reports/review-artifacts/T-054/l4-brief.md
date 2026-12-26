# T-054 L4: the points of the look's review

L1, L2 and the joining passed; L3 with L3b failed on four MAJOR (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only: `data/reviews/t054-l3-opus-r1.json`, `t054-l1-opus-r1.json`, `t054-l2-opus-r1.json`, each finding with its repair; probes `ship/reports/review-artifacts/T-054/opus-r1/`, README there).

**Branch:** `agent/T-054-l4-points` from `5bc63404` (the joined app). Another builder changes `ReportPanel.tsx`, the Block button, `ChatScreen.tsx` around the report, `authController.ts` and `eventSocket.ts` at the same time (T-048 A7k): F-T-054-36 (Block) belongs to that slice, leave it; touch `ChatScreen.tsx` only for 34. A review of the bio form runs too: leave `ProfileSetupScreen.tsx`.

First commit: 33, 34 and 35 as red tests of our own.
1. **33 (MAJOR):** there is always exactly ONE filled button on a profile, and it sends what stands above it. With "Ask a question" open and a question chosen, that question is what stands above and what the filled button sends ("Send this question"); the hello is not offered meanwhile; closing the questions brings the hello back. Nobody can send something else than they see.
2. **34 (MAJOR):** `Field` hands on the height limit; the message field grows to five lines, then scrolls inside itself; test at one, five and twelve lines, also at twice the letter size.
3. **35 (MAJOR):** the whole tile of a friend and of a search result can be tapped, its edge and padding included; one stop for a screen reader, one role, the same guard as today.
4. **37, 38, 39, 40:** above the hello stands "You will send:" (small, grey), and the list has its heading "Choose an intro" again; order: circle, name, common line, chips, bio; "Choose other words" tells a screen reader whether it is open, and the filled button stays reachable without passing 34 chips (it stands above the opened list); if the chosen hello falls away, the first possible one takes its place and is shown.
5. **41:** a tab's words never break inside a word: at large letters the size of the tab words is limited (`maxFontSizeMultiplier`, about 1.3, only here) and "Find friends" may take two lines.
6. **44:** a language inside an interest keeps its capital ("You both like Urdu poetry").
7. **42, 43, F-T-054-1, 2, 17:** tests that hold what they say: the chosen hello is shown and goes out, the language goes out as its code; the look rules see `maxHeight`, named heights and computed colours; the walk refuses two theme colours on each other that do not pass 4.5 to 1; the test at twice the size says which control is reached.
8. **F-T-054-3:** a focused field has a second sign beside the colour (the edge two wide, without a jump). **16:** a field with many lines begins at the top. **4:** the book says at its top what it cannot show.

About 350 lines with tests; past 450 cut (1 to 4 first). Checks, commands, trailer and the end as in `l2-brief.md`; ONE full app run at the end. The book anew. Text `data/pr-t054-l4-body.md` with a table of faults. Unclear points: at most 8 lines with your recommendation first; if nothing is unclear, begin.
