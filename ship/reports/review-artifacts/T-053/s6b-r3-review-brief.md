# Review: T-053 S6b, the narrow pass after round 2 (D-500), fresh Opus: these lines only

One pure function shows other people's words in a terminal, each line with a mark, so that no text can fake a line of the staff command. Two rounds found signs that a terminal draws wider than the function counts. The rule is now turned round: everything from U+2000 up counts two columns except a short list. You check whether that closes it. You wrote none of it. **Your seat has little left this week: read narrowly.**

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `ship/reports/review-artifacts/T-053/s6b-r2-review-brief.md` and `s6b-review-brief.md` (its rules for commands hold for you too); `data/reviews/t053-s6b-opus-r2.json`; scripts in `ship/reports/review-artifacts/T-053/s6b-opus-r2/` (`hands.*`, `measure.*`, `sweep.mts`: use them again; `faults.config.mts` with an own cache folder for each fault).

**Diff:** `acd7a480..98aa54ed`. **Your folder** is in my message: `git switch --detach 98aa54ed`. Status of F-T-053-191 and 192; new findings F-T-053-201 to 205. Only a fault in or through these lines fails the gate.

1. Measure in tmux: every code point below U+2000 and every one on the list of exceptions, alone and with U+FE0F, U+20E3, joiners and marks: is any drawn wider than counted? Above that two columns are the most a terminal gives; is that true for the combinations?
2. Is too much counted anywhere so that something breaks or is lost (a width of 24, a letter that no longer fits a line, an endless loop)? Urdu and Hindi samples, a family emoji, a heart with its selector.
3. Does the new test hold the rule, and the random test the spaces? Two faults of your own.

**Checks:** the test file, lint of the two files. Scratch only in `data/t053-s6b-opus-r3/` at the ROOT of your folder, without links; leave it until I write that my copy is made. No tracked file is changed. Result file `data/t053-s6b-opus-r3.json` in the form of round 2. No read-back: start, and finish with the verdict, the status of the two points, new findings in one line each, what you did not verify.
