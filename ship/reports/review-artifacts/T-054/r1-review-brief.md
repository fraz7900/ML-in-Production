# Review: the app's new look and the joining of its lines (T-054 L1 to L3b), fresh Opus

Yaarian is a friends-first calling app; the first outside test has friends and chat, no calls. T-054 gives every screen the look that the user chose, in light and dark, and joins the app's lines (repairs, bio and question, look). L1 is by one builder, L2 to L3b by another model (Gemini). You wrote none of it. What the app does must be the same as before, except the few changes that the briefs allow.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; D-529, D-531, D-534, D-535 in `ship/decisions.md`; `tasks/T-054.md`; the briefs `ship/reports/review-artifacts/T-054/l1-l3-brief.md`, `l2-brief.md`, `l3-brief.md`, `l3b-brief.md`; the builders' texts in `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/data/` (`pr-t054-l1-body.md`, `-l2-`, `-l3-`, `-l3b-body.md`: claims to be checked); the pictures `data/mvp/look-a/` (local; `look-A.jpg`, `sheet-1.jpg`, `sheet-3.jpg`, `sheet-4.jpg`, `sheet-9-dark.jpg`) and the picture book `data/look-a/book-light.html`, `book-dark.html` in the builder's folder; probes with the real React `T-048/a7g-opus-r1/` (README there).
**Your folder** is in my message: `git switch --detach 5c41c198`, `npm run build:shared` in `projects/yaarian`.

| Slice | Diff | New ids | Result file |
|---|---|---|---|
| L1, L1b, L1c | 33f847da..38f473bd | F-T-054-1 to 15 | `data/t054-l1-opus-r1.json` |
| L2 | 38f473bd..62d0a77e | F-T-054-16 to 25 | `data/t054-l2-opus-r1.json` |
| joining | 62d0a77e..a60b6931 (merges of 60b801db and 9c3f2cbf), and the later merge of 18912aac in 4d1a5fa8 | F-T-054-26 to 32 | `data/t054-join-opus-r1.json` |
| L3, L3b | a60b6931..5c41c198 (without that merge) | F-T-054-33 to 50 | `data/t054-l3-opus-r1.json` |

The lines that were joined have their own reviews (T-048 A7h to A7j now, T-055 b3 and b4 done: FAIL, repaired in b5): judge the JOINING, not them again. Open there and not to be reported: F-T-055-16 to 23, 31 to 33.

**Look hardest at**
1. **Nothing but the look:** go through every screen, old (`33f847da`, `9c3f2cbf`) against new: words, order, buttons, conditions, labels and roles for a screen reader, live regions, what is announced and when, guards against double taps, what lies beneath a cover. Allowed: names for languages and interests, "You both like ...", "Voice calls are coming soon.", the hello behind "Choose other words", the name alone in a request, the kind of buttons.
2. **Sending a request with one tap:** the first hello is chosen by itself. Can somebody send without having seen what is sent, or to the wrong person; is the chosen hello always the one that goes out; what happens with "Choose other words" open, with the question open, after a failure?
3. **Readable for everybody:** contrast of every pair as it is really drawn (also disabled, focused, on a tile, on a chip, error words, the opener, small grey words), light and dark; colour never the only sign; touch height; twice the letter size and 320 wide: what is cut, what cannot be reached; right-to-left words in a bubble, a chip, a bio.
4. **Dark mode:** a change while the app is open, on each screen; anything that stays in the old colours; the keyboard, the status bar; what the claim about Android without a new package rests on.
5. **The joining:** each promise of the joined lines still holds in the joined app; nothing is lost in a conflict that was solved by hand (`kit.tsx`, `ChatScreen.tsx`).
6. **The names:** every code of the server's list has one; a new code shows itself; `introLanguage` that is sent stays the code; "You both like ..." only from what is really in both profiles, also when the own profile is not loaded or has just changed.
7. Everything drawn with the real React, light and dark, and pressed. Faults of your own, an own cache folder for each, each proven loaded. Does a colour outside the theme, a word without a style or a fixed height turn a test red?
8. Is the picture book honest: does it show what the app draws, and may its script stay in the repository?

**Checks:** the touched tests and their neighbours, typecheck, lint. No full app run (clean: 3798 at 4d1a5fa8). At most 4 workers, one run at a time; others run tests too. Scratch only in `data/t054-opus-r1/` at the ROOT of your folder, without links. You may draw the book with the headless browser under `~/.cache/ms-playwright/chromium_headless_shell-1255/` (local files only) to look at it.
**Commands and the way to finish** as in `T-052/e9c-review-brief.md`: short plain ones, no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, never `npx`; long runs as background commands whose log you read when they end (not the Monitor tool); a dcg block is reported and not walked around. Leave your scratch until I write that my copy is made. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: the pictures never go into it.
A BLOCKER or MAJOR needs a saved reproduction. `line` is one number; `decision` null; status `open`, `fixed`, `deferred`, `regressed`. Points of another task than T-054 go into the summary. No read-back: start, and finish with a verdict for each slice, new findings in one line each, your answers, what you did not verify, and in three sentences how the app looks to you beside the pictures.
