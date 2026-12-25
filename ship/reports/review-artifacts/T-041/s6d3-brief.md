# T-041 S6d3: the open points of the yes (after S6d2, same folder)

Branch `agent/T-041-s6d3-open-points` on top of S6d2; findings in `data/reviews/t041-s6c1c-opus-r1.json` and `-s6c2-opus-r1.json`, probes in `ship/reports/review-artifacts/T-041/s6c2-opus-r1/`. About 150 lines, past 230 tell me.
1. **2192, 2188, 2190 first (CI):** the set-up of `accept.test.ts` (and its new neighbours with the same helper) gets 60 s; the closing half is run again when the yes got a 503, or the closing key is not shared; the old request is 58 s old.
2. **2177:** the repeated yes gets the same 3 s limit, with a test.
3. **2176:** comment and README say the truth: a 503 may, rarely, hide a stored yes; the repeat then gives the same call. The text of S6c1c as well (2044: only the first yes).
4. **2178, 2189, 2191:** the limit held from both sides; what the yes waits for is asserted behind a block and a closing; the order "create first, late yes second" forced.
Then the full backend suite and `test:e2e` once, when no other suite runs. Text `data/pr-t041-s6d3-body.md`.
