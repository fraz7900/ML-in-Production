# T-039 S4.2f, fix pass 1 of the phone screens

First round of `fc847300`: Opus PASS (4 MINOR, F-T-039-1521 to 1524), Astra FAIL (3 MAJOR: 1541, 1542, 1545; MINOR 1543, 1544, 1546 to 1552). Main checkout, read only: `data/reviews/s4-2f-opus-r1.json`, `s4-2f-astra-r1.json`; tests in `ship/reports/review-artifacts/T-039/s4-2f-opus-r1/` and `s4-2f-astra-r1/` (README first).

Branch: new `agent/T-039-s4-2f-fix1` from `fc847300`.

## The idea behind most points
You moved the state of a call to the session. Do it completely: **the REPORT belongs to the session too.** One reporter for each runtime, made once, that watches the controller from the start of the session to its end, whether a screen is there or not. The screen only shows and passes on taps. Then most points fall away together:
1. **1545, 1546:** phases, the last reading and the 5-second clock run without a screen; an end is written at the moment of the end, never with time added later.
2. **1541 (this one would spoil a measured run without a word):** the probe of the room and the track that the runtime really uses is kept with the runtime; a rebuilt parent (`HarnessPairing` too, not only `HarnessCall`) makes no second one. Test with the real parent and its factory.
3. **1547, 1549, 1544, 1550:** every callback and every late answer knows its session, its call and whether its panel still lives; a retired one does nothing and writes nothing.
4. **1552:** a Block that is confirmed late writes `blocked` once, for the call it belonged to.

## Words after a Block (1542, 1521, 1522, 1548, 1551)
**As long as the Block request may still succeed, its outcome is "not known", whatever a consent read says.** So: no "did not arrive" and no Call while the request is alive or its result unknown; one sentence and the safety box that say the same; when it is settled: arrived (good end, also after a rebuilt screen, instead of looking for a partner) or refused (then, and only then, "The block did not arrive" with Call). If the cable seems to be out, that comes first: "Check the cable and wait." Never two texts that contradict each other: your test over all states gets the safety box as a third part.
**1543:** only the Block of the person of this pair counts. **1523:** send me the final sentences for the guide; **1524:** the two missing tests.

## Limits
About 320 lines with tests; past 380 tell me at that moment. Everything else as in `s4-2f-brief.md` (nothing in `src/`, line format locked, checks, commands, scratch, one push, no pull request). Red first: the reviewers' cases for 1541, 1542, 1545. For each deliberate fault in Jest a cache folder of its own. Text `data/pr-t039-s4-2f-fix1-body.md`.
After it a fresh Opus and a fresh Astra; an open MAJOR after that gets one last narrow pass.
