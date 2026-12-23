# T-039 S4.2b: what the test screen reports to the computer, and the small points of S4.1 and S4.2a

You built S4.1 and S4.2a. Same folder, new branch `agent/T-039-s4-2b-report` from `ca5c53a4`. Everything of `s4-2-brief.md` that S4.2a left open, points 5 and 6 above all; the locked format: `t039-s4-line-format.md` (both in the main checkout, `ship/reports/review-artifacts/T-039/`).

1. **`dev/harnessStats.ts`:** transport of sending and receiving (`proto`, `port`), bytes summed over ALL candidate pairs, received audio energy, microphone as the app knows it. What cannot be read is `null`; a reader that throws or hangs never disturbs the call (own time limit).
2. **`dev/harnessLine.ts`:** the only file in `dev/` that may log; exactly the locked format; a value that does not fit is never written, the field is `null` where the format allows it, otherwise the line is left out. `privacy.test.ts` gets the rule for this one file.
3. **When:** a line for each change of phase (the words of the pairing steps mapped to the locked list), for each tap BEFORE it acts, a reading every 5 s while connected and once at the end; the timer ends with the call. "I hear the other side" writes its tap.
4. **A refusal that cannot get better** (403, 404, 409 with a fixed word) stops the pairing at once with its own sentence and the next step.
5. **Tests** of the status line, Try again, and `AppRoot` with its own screens.

Tests as in `s4-2-brief.md`: a falling sum, a reading that cannot be had, two calls one after the other (`c` counts on, `n` goes on), the app in the background, the exact lines of one good call compared as a whole; a random check that no line can carry a word that is not in the format.

About 400 lines with tests; count at each commit, stop at 430. Not here: the reader on the computer (built, S4.4d1), `--rehearse`. If the format does not fit somewhere, tell me: it is locked, and the other side is built.

First your plan in at most six lines, then go straight on unless something does not fit. If your account stops you, go on when it is back. Checks, commands, one push, text (`data/pr-t039-s4-2b-body.md`), short final message as before.
