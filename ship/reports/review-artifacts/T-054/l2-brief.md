# T-054 L2: the look of the screens around the app

You continue what another builder began. Read in this order (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `tasks/T-054.md`; `ship/reports/review-artifacts/T-054/l1-l3-brief.md` (the values, what the pictures may and may not decide, "Must stay"); `T-054/pr-t054-l1-body.md` ("For the next builder": how the theme and the parts are used); the pictures in `data/mvp/look-a/` (`sheet-1.jpg` first) and, in the same folder, `book.html`, how the screens look now (open `shot-light.png` with your picture tool if you cannot draw a page).

**Branch:** `agent/T-054-l2-around` from `38f473bd` (L1, L1b and L1c). Only: registering, profile setup, settings (the page in `SignedInApp.tsx` and what it leads to), `ConfirmScreen`, `SignOutQuestion`, `SuspendedScreen`, `UpdateCover`, `DeleteScreen`, `NotYet`, the screens in `App.tsx` for loading, an unreadable sign-in and starting anew. **Not** people, profile, requests, friends, chat, report, tabs: that is L3, later.
At the same time others change `ProfileSetupScreen.tsx` and the settings page (T-055: a bio, "Edit your profile"), `ChatScreen.tsx`, `DiscoveryScreen.tsx`: in the first two change only styles and the kind of a button, nothing else, so that a merge stays small.

1. **One main button for each screen.** What a person came for is filled; everything else is plain coral text. Red and filled only where something is lost for good AND it is the last step ("Delete my account" on its own question, "Close it and make a new one"); there "Go back" is the plain one, and it stays first in the reading order as today. "Sign out on this phone" on profile setup becomes plain text.
2. **Space and size:** title 28, one grey line under it where there is one, 24 between groups, 16 inside a group. The two boxes on the registration ("18 or older", "terms") are real boxes with a tick, 48 high, the whole line can be tapped, and their state is told to a screen reader as today.
3. **Text in a field** stands in the middle of its height, not at the top; a field with focus has the action colour at its edge.
4. **Disabled buttons:** their words must still be read easily (the pale coral with white words is too weak): choose a pair from the theme that passes 4.5 to 1, light and dark, and add it to the contrast test.
5. **Settings:** tiles with a heading each (your account, about calls, help and safety as they are today), sign-out and delete at the end, both plain text; what they open is unchanged.
6. **Suspended, "please update", deletion:** quiet, no red ground, the sentence first, then what one can do.
7. The letters of the phone at twice the size: every screen of yours drawn once like that; nothing cut, every button can be reached by scrolling.

No text changes, no change of order, conditions or labels. The existing tests stay green without changing what they expect; the walk in light and dark covers your screens. Rename `lookDebug.test.ts` to what it is.

About 350 lines with tests; past 420 cut. Run: `npm run typecheck`, `npm run lint`, the touched tests, `npm test -w @yaarian/mobile -- --maxWorkers=4` once at the end, `bash scripts/check.sh`, and the book: `env LOOK_BOOK=1 npm test -w @yaarian/mobile -- lookWalk`.
**Commands:** short plain ones, one step each; no heredoc, no `sed` or `perl` for edits, no variable in a redirect, no `rm` or `mv` (rename a tracked file with `git mv`), no `git checkout` of files, never `npx`; output files only in `data/` of your folder. A block by the command guard (dcg): stop that step, report code and command, do not reach the same thing in another way. No install, no container, no pull request, no push to `main`, no force-push. Never commit the pictures or the book. The repository is public: no personal details. Never touch the folders `t-039-201-review-opus` and `t-039-s4-3-computer`.
Commit messages end with `Co-Authored-By: Gemini Helium <noreply@google.com>`. Text: `data/pr-t054-l2-body.md`.

**Before you build:** read, then write me in at most 12 lines how you understood it, which files you will touch, which button of which screen becomes what, and what is unclear, with your recommendation. I answer, then you build.
