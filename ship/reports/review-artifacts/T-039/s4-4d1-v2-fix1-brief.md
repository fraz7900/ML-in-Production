# T-039 S4.4d1 v2, fix 1: the one repair of the program's hint (D-450)

The user has decided: two readers (an Opus and an Astra reviewer) judge each measured run; what your program says is only a HINT. So it no longer has to be perfect, but it must not say PASS where nothing was shown. One repair, small, then it stays.

Branch `agent/T-039-s4-4d1-v2` (head `8db3a56e`), new commits on top. Findings in the main checkout: `data/reviews/s4-4d1-v2-opus-r1.json`, scripts in `ship/reports/review-artifacts/T-039/s4-4d1-v2-opus-r1/` (`repro.test.ts`: 18 red cases).

1. **1401:** "nobody tapped End" only if both phones' records are whole up to the end; otherwise UNKNOWN with the right next step.
2. **1402:** whatever MAY lie inside the talking counts against PASS; only what certainly lies inside counts for a FAIL. One place for that rule, used by rules 3, 4, 5 and 7. With it **1404** (how far two looks are apart; the limit of rule 5 becomes about 4 s, with the sum beside it).
3. **1403:** a reading that proves something must be near: at most 12 s from the moment it proves; an unknown value in between makes it "not known".
4. From the same lines, if they cost next to nothing: **1407** (the reading after `ended` counts for nothing but a tap in the last 5 s), **1408** (the earlier of two End taps). **1406, my ruling:** "lost" on the OTHER phone within 5 s after a stop tap counts as an ordinary end, because the server closes the room at the same moment; the sentence names it.
5. The word: every result says "Hint: ..." and, once, "Two reviewers decide with the recorded numbers."
6. **Not now:** 1405, 1409, 1410, 1411: name them in the text as known weak points of the hint.

The three properties of your table stay, and healthy worlds stay PASS at the widths the reviewer measured (lines ±0.75 s, dumps up to 1.5 s long with 0.5 s of pause); say the new widths if they change.

Limits: about 110 lines with tests; past 150 tell me. Script tests, jest for the phone files, typecheck, lint, check.sh; push once; text up to date; scratch clean; the old rules for commands. Your seat (claude3) is fairly full: if its limit comes near, commit locally and tell me.
