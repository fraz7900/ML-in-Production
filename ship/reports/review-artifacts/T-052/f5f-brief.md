# F5f: the waiting "thanks" does not wait for the profile (T-048), app only

**Starts only after the user's yes to question 63 (D-569).** Part of: the app for the first small test (`docs/project-map.md`). Branch `agent/T-052-f5f-thanks-line` from `bc70285ab964994adf1fca5b07679b69b3bb9b79` (your F5e). Finding: F-T-048-790 in `data/reviews/t048-f5e-astra.json`; reproductions `f5e-s/wait.test.ts`, `check.test.ts`, `remount.ts` beside this file (main checkout, read only; see its `README.md`).

**The fault.** F5e draws the waiting thanks only when the own profile is there (`profile.data === null ||` in the banner of `SignedInApp.tsx`). If the screen is built anew and that profile cannot be loaded, or its answer never comes, nobody ever says the thanks, although the screen is free. Without F5e it was said there.

**Why the condition was there.** The line is built anew when the waiting screen gives way to the tabs. Said on the waiting screen, it would then be gone at once.

**The repair, two small changes in `SignedInApp.tsx`:**
1. The condition `profile.data === null ||` goes away: the thanks is drawn on every screen of the app that is free, also the waiting screen and the setup screen.
2. The banner keeps its place in the tree: the same `key` in all four branches (setup, waiting, chat, tabs), like `question` a few lines below it. So the line that spoke stays the same one when the screen under it changes: it stays to be seen and says nothing again.

What makes it go away stays as it is (other tab, other chat, a form opened after it was said). About five changed product lines; nothing in `safetyOutbox.ts` or `ReportPanel.tsx`. If the key does not do it, stop and tell me; do not look for another way yourself.

**Order.** Read-back in five lines, then wait for my go. First commit, red tests only (`__tests__/f5fApp.test.ts`), iOS counted at the announcement and Android at the live line, both ways of building anew:
- the profile fails with 500, and its answer never comes: the thanks is said once, on the waiting screen;
- the profile then loads: still to be seen, not said a second time, no second filled live line;
- the profile loads fast (as in `f5eApp.test.ts`): said once, still there;
- the setup screen (404): said once;
- after it was said: another tab, a chat opened, a chat left: gone, and not said again.
Then the repair. Then your faults one by one, cache off, each proven loaded: the condition back; the key left out in each of the four branches, one by one; not marked as said.

`f5eApp`, `f5dApp`, `f5cApp`, `f5bApp`, `f5App` and the near outbox suites stay green unchanged. Typecheck, lint. NOT the full run: I do that, and only after you have reported.
**Rules and trailer:** as in `f5d-brief.md`. The repository is public: no personal, cost, tester or legal details.
**Answer in few lines:** the head, the diff, red-then-green, the fault table, what was not run. Also in `data/f5f/pr-body.md`.
