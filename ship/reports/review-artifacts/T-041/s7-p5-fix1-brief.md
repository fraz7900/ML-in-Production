# T-041 S7 P5, fix pass 1 (the machine of the person who is asked)

Review round 1: P5a1 PASS, P5b1 FAIL (F-T-041-2211), P5b2 PASS; the rest MINOR. Findings with fixes: `data/reviews/t041-s7-p5a1-opus-r1.json`, `-p5b1-`, `-p5b2-` in the main checkout; reproductions, random runs and faults: `ship/reports/review-artifacts/T-041/s7-p5-opus-r1/`.

**Two slices on top of `974afbcd`, each under 400 lines:**

## P5c, behaviour (branch `agent/T-041-s7-p5c-fixes`)
**First commit: the reviewer's reproductions as failing tests.** Then:
1. **2211 (MAJOR):** one deadline of 10 s for the slot, set once, never anew. **`joinPractice` after `true` gives exactly one of two words: `connected`, or `over`** (finished, never connected, for whatever reason; the call controller has sent the "End" itself where one is needed). So the machine gets both inputs: `over` leads to "The call could not be set up." and to NO "End" of the machine. A safety net of its own (25 s from the join, neither word came): the same text and "End" once. The words are the same as in the asker's machine (`joined`, `joinOver`), which gets the same change now (branch `agent/T-041-s7-p3d-fixes`).
2. **2212:** a 200 without the marker, or false, means that the call is already over: "The call could not be set up.", no join, no "End". The plan's table was wrong (corrected there). Another phone gets 409.
3. **2213:** a final word by event before an older read: the text "This request is no longer open." comes.
4. **2201, 2202:** an older list never brings back what a newer one no longer has; a request that arrives after I blocked the asker never becomes a card (the block is remembered for the run).
5. **2221:** the clean-up takes only its own read.

## P5d, what holds it (branch `agent/T-041-s7-p5d-tests` on top)
1. The reviewer's random runs as a test of the app: fixed seeds, some hundred runs, a few seconds: no yes without a tap on that card, never two joins, "End" only for a call that this session accepted and never joined, always an end by itself, the asker's wait bounded.
2. The faults of 2203, 2214, 2223: each turns a test red, or is named with the reason why a right runtime cannot meet it.
3. **2222:** ONE list "What P6 must keep" in the head of `answerMachine.ts` and in the text, with the reviewer's eight points.

P5a2 (the reads of rule 2, the three tries of "Not now") still waits for the user's question 17 and comes last; its text stays out. No existing test is weakened or deleted; where a rule changed on purpose, say which and why. If a point contradicts the plan or another, stop and show me. Checks, commands, texts (`data/pr-t041-s7-p5c-body.md`, `-p5d-body.md`) and finish as before; full app run once at P5d's head. Then a fresh reviewer looks at the fixes only (round 2).
