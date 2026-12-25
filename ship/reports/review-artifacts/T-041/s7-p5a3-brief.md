# T-041 S7 P5a3: fix pass 1 for P5a2 (no dead card behind a text)

P9c PASS; P5a2 FAIL because of F-T-041-2501. Findings with a tried repair: `data/reviews/t041-s7-p9c-opus-r1.json`, `-p5a2-opus-r1.json` in the main checkout; the probes (`probes.test.ts`, the three "OPEN:" cases) and `faults.mjs` (`f-repair`) in `ship/reports/review-artifacts/T-041/s7-p5a2-opus-r1/`.

Branch `agent/T-041-s7-p5a3-no-dead-card` on top of your P10a, about 130 lines, past 220 tell me. **First commit: the three "OPEN:" cases as failing tests.** Then:

1. **2501 (MAJOR):** the length is checked whenever a card comes into sight, also after a text was closed or a "Connecting" ended, not only when a request becomes the front one. Look for every other way by which something is uncovered (a block of the front one, a text without a card, the end of a call's screen) and hold each with a case.
2. **2503, close it as well:** when the app comes back to the front and the length of the shown card is over by the app's own counting, nothing is drawn for it until the read or the list has answered.
3. **2502, 2491:** the seven faults that no test notices.

No existing test is weakened. Checks, commands, text (`data/pr-t041-s7-p5a3-body.md`) and finish as before; the full app run once. Then a fresh reviewer looks at the fix only (round 2), together with P10a.
