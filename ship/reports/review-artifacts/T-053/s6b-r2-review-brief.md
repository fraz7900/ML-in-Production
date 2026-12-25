# Review: T-053 S6b fix pass, fresh Opus, round 2, a delta review (61 lines)

One pure function shows other people's words in a terminal, each line with a mark, so that no text can fake a line of the staff command. Round 1 failed it: wide signs counted as narrow let a person write a screen line without the mark. This checks the fix commits only. You wrote none of it. **Your seat has little left this week: read narrowly.**

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `ship/reports/review-artifacts/T-053/s6b-fix-brief.md` (what was asked), `s6b-brief.md`, `s6b-review-brief.md` (decisions; its rules for commands hold for you too); `data/reviews/t053-s6b-opus-r1.json`; reproduction in `ship/reports/review-artifacts/T-053/s6b-opus-r1/`; the rubric in `docs/review-protocol.md`.

**Diff:** `4da742cd..acd7a480`. **Your folder** is in my message: `git switch --detach acd7a480`. Status of F-T-053-176 to 179; new findings F-T-053-191 to 200.

**Look at**
1. **176:** run the reproduction again (tmux is here). Then all code points against an independent source (Python's `unicodedata.east_asian_width`, and the C library's `wcwidth` through Python): is there any that a terminal draws wider than the function counts? Combinations count too: a sign with U+FE0F, regional indicators, a keycap, joined emoji, skin tones, a sign that the function counts as none.
2. **178, 179** as in the brief. Can what is now left out (lines without a visible sign, joiners, marks) hide something that was written, without a word about it?
3. **The random-strings test was loosened** (spaces are no longer among the letters that must come back): is a real loss now unnoticed?
4. Urdu, Hindi and emoji are still readable, although some lines break earlier.
5. Two or three faults of your own, each as a single plain command.

**Checks:** the test file, lint of the two files; the typecheck after `npm run build:shared`. Scratch only in `data/t053-s6b-opus-r2/` at the ROOT of your folder, without links; leave it until I write that my copy is made. No tracked file is changed. Result file `data/t053-s6b-opus-r2.json` in the form of round 1. No read-back: start, and finish with the verdict, the status of the old points, new findings in one line each, what you did not verify.
