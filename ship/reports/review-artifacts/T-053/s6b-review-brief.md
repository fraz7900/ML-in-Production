# Review: T-053 S6b (other people's words, shown safely in a terminal), fresh Opus, round 1

Yaarian is a friends-first calling app. Whoever reads reports will do it with a command in a terminal. This slice is one pure function that turns any text of a person into lines that cannot fake a line of that command, hide something or steer the terminal. Nothing uses it yet. You wrote none of it. **Your seat has little left this week: read narrowly, no broad search.**

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `ship/reports/review-artifacts/T-053/s6b-brief.md` (what was asked); the rubric in `docs/review-protocol.md`. Decided by me afterwards: every character with `Default_Ignorable_Code_Point` is shown, except U+200C, U+200D, U+FE0E, U+FE0F; `<+3 marks>` is a count; the line for left-out empty lines carries the mark.

**Diff:** `4ff6e61c..4da742cd` (two files under `projects/yaarian/services/backend/src/staff/`). **Your folder** is in my message: `git switch --detach 4da742cd`. New findings F-T-053-176 to 190.

**Look hardest at**
1. **Can a text still fake or steer?** Try to break it: every code point alone and in pairs with the dangerous ones, sequences cut by removed signs, C1 as code points, lone surrogates, a line that looks like the mark itself, text that fills the width exactly, spaces and wide blanks that push words to the next line, letters that look like the frame, right-to-left text that turns the mark or the words behind it round. What does a real terminal do with mixed Urdu and English in a framed line: can the order on the screen mislead, although no sign is hidden?
2. **Nothing true is lost:** Urdu with joiners, Arabic number signs, emoji with joiners and selectors, combining signs up to 8, Indic scripts, very long words. What was written can be read.
3. **Time and size:** 100,000 characters of the worst kind (combining signs only, one joined emoji without end, line breaks only, tags). No endless loop, linear.
4. **Width:** never wider than asked, by the rule the file gives itself; no line without the mark except those the function says itself.
5. Do the tests hold it? Three or four faults of your own.

**Checks:** the test file, typecheck, lint of the two files. Nothing needs the database.
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`. Every script of yours has a time limit (`timeout 60`). If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Never print the dangerous characters to your own terminal: compare inside the script, or print escapes. Scratch only in `data/t053-s6b-opus-r1/` at the ROOT of your folder, without copies of `node_modules` or links; leave it until I write that my copy is made. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal details in result files.
A BLOCKER or MAJOR needs a saved reproduction. Rate as if somebody read reports with it today. Result file `data/t053-s6b-opus-r1.json` in the form of `data/reviews/t053-s2a2-opus-r1.json`. No read-back: start, and finish with the verdict, new findings in one line each, your answers in short, what you did not verify.
