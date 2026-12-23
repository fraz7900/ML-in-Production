# T-039 S4.4d1: fix pass 1, the verdict must never say PASS for something that was not shown

You built the readers (A, `2b1a1221`, PASS with 5 MINOR) and the verdict (B, `bf3f1b21`, FAIL with 4 MAJOR). This comes after S4.4f. Findings F-T-039-1101 to 1105 in `data/reviews/s4-4d1a-opus-r1.json` and 1111 to 1120 in `s4-4d1b-opus-r1.json` in the main checkout; the reviewer's red tests, its own model of the rules and its breakages: `ship/reports/review-artifacts/T-039/s4-4d1-opus-r1/` (`repro.test.ts` with `world.ts`, `probes.ts`, `fuzz.ts`, `mutants.py`). Folder `t-041-197-review-astra`, branch `agent/T-039-s4-4d1-verdict` (the fixes of A come on top of it too; no new branch, no rewriting).

First your plan in at most eight lines, then go straight on unless something does not fit.

1. **1111, 1114:** a tap counts only while its call is connected on that phone; End and Block are proven only on a live call.
2. **1112:** the verdict is told how many phones (two, or one and the tone peer) belong to the run; whatever is missing is UNKNOWN. The tone peer has its own input (what it heard from the phone while the person counted and while they were silent); without it, proof A is UNKNOWN. **Tests for the case with one phone.**
3. **1113:** all phases of a call are read, not only the first of each word: a second `connected`, a `lost` after an `ended`, a change out of order: that attempt is not PASS.
4. **1118 (my ruling):** both fields are used. The received energy must have grown between connected and the end, and between the start of the call and each "I hear" tap; no growth at all while bytes flow: FAIL "sound data arrived, but silence". `mic: false` while connected: FAIL; `null`: not known.
5. **1115, 1116, 1117:** a gap in the dumps inside the limit is UNKNOWN, never "off"; 300 seconds are measured on each phone with an allowance that you name and justify (a phone may be connected one or two seconds later); a dump carries the time of its start AND its end, and what the phone was between them is unknown.
6. **1101:** Android's documented `no config` line of another app is understood. 1102: a line that arrives twice is a double, not a restart. 1104: the sentence says that mode and speaker belong to the phone. 1105: the prefix only at the beginning of a message.
7. **1103, 1119:** each breakage that stayed green turns a test red, or the text says why not; above all 200 instead of 300 seconds. 1120: the sentences, the number of tests.
8. The reviewer's model (`fuzz.ts`): at least 20,000 damaged runs, no PASS where the model says no; its 23,000 healthy runs: none FAIL or UNKNOWN. List every difference that you keep on purpose.

About 300 lines, past 350 tell me at that moment. The line format stays locked. Checks, commands, scratch, one push, texts, short final message as before.
