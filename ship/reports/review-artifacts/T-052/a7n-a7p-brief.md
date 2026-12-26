# Two repair slices of the app: A7n (report form and Block) and A7p (old answers and the finger)

App only. The review of A7k, A7k2 and A7m failed (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `data/reviews/t048-a7k-opus-r1.json`, `t048-a7k2-opus-r1.json`, `t052-a7m-opus-r1.json`, each finding with its repair; probes and planted faults `ship/reports/review-artifacts/T-052/app-last-q/` (README there: how they run, which rows are red).
**Base:** the head of `agent/T-051-app-last` that is in my message (it holds A7k2, b7, b8 and A7m).

**How this pass is judged. Read this twice.** Four points of A7k and three of A7m stood as done in the texts and were not. So this time:
- The FIRST commit holds the reviewer's red rows as tests of our own, through the real app (the probe's way: `App`, the real React, the real screens), one for each finding. Write into the text the output that shows each of them red.
- A point is done only when that test is green without having been changed. A test that calls the inner function itself, or passes a value that the app never passes, proves nothing (that is how 565 and 579 slipped through).
- Afterwards you run the reviewer's planted faults (`faults.js`, names below) and your own, ONE BY ONE, and the text has a table: fault, file and line, the test that went red, its message. "Not run" is an honest answer; "covered" without a run is not.
- No older test is changed to fit the code. If one must change, stop and ask.
- What is not done stands at the TOP of your report.

## A7n: `agent/T-048-a7n-report-form` (`ReportPanel.tsx`, `ChatScreen.tsx`, `BlockBack`, `appOwner.ts`, `authController.ts`, the clocks)
1. **577 (MAJOR):** the chat's "Back" and the form's "Back" wait with the guard from the moment the form opened or closed; the half-written message stays.
2. **578 (MAJOR):** after every kind of thanks (also the late one) "Send report" stays off until the person writes or chooses something new; remembered is the state AFTER the success.
3. **579 and 626 (both MAJOR):** the thanks and the emptying belong to the form that sent, known by message and place, not by the reason: another reason tapped meanwhile in the same form still gets the thanks; another message's form gets none and keeps its words; a draft belongs to its message. The older test of F-T-033-862 (another reason) gets its former expectation back.
4. **565 (MAJOR), 641:** the number of the question goes along with every request and comes back with its refusal, in the whole app; tested through `AppRoot` with refusals that come 3, 6 and 9 s late.
5. **The finger:** the Block question, the report form and their guards use A7p's helper `ui/tapGuard.ts` as it is on your base: `onTouchStart`, `onTouchEnd`, `onTouchCancel`; slide off and back, a second finger, a screen reader's activation. (A7p repairs the inside of the helper at the same time; you do not touch that file.)
6. **627:** on a call Block works at once, always. **628:** the Block question is spoken as `ConfirmScreen` does it. **630:** when a cover goes away, the guard's time begins anew, in both questions. **403:** the name of a person who is gone does not come back in the late notice.
7. Tests for k6, k7, k13, k14, k17, s2, s3, s6, `App.tsx:213` (566), 580 and 391.

## A7p: `agent/T-052-a7p-answers-and-finger` (`loaderStore.ts`, `latestOnly`, `RequestsScreen.tsx`, `DiscoveryScreen.tsx`, `SignedInApp.tsx`, `practiceCard.ts`, `PracticeCard.tsx`, `tapGuard.ts`)
1. **455 (MAJOR), one rule in the two helpers:** the number of the last reading that ANSWERED is remembered; an answer counts if its number is higher; a failure is said only if no older reading is still out and nothing newer has answered. Friends, requests, an open chat, the search.
2. **416 (MAJOR):** a refresh that was skipped because Browse was out is made up when Browse is back; the person who is gone does not come back into the list.
3. **454 (MAJOR), 411:** a touch never outlives its card, its button or its finger: a new touch on another card or button begins anew; a missing end, two ends in one event and a cancel leave nothing behind; the mark for the tap that follows an ended touch falls away one turn later; a screen reader's activation works afterwards at once.
4. **456:** one way for all lists: if a refresh that the person did not ask for fails, the list stays and nothing is said; if the person asked for it (a tap, pulling down) or there is no list yet, it is said.
5. **458:** the table of reads is completed (friends after an accepted question, the own profile in the edit form, names, practice lists, account status), and the reading after an accepted question goes through the same helper.
6. **457, 601:** tests for m1 to m22, above all m5 to m9 (a chat whose person is gone stays empty) and m14 to m19 (`onTouchStart` handed on, on every screen); the two empty tests become real ones: the search with an old answer, and the app started at its real default export.

## Both
At most 400 lines each with tests; past 480 stop with the cut. One test run at a time, at most 2 workers; ONE full app run at the end, only after you have asked me for the turn. Typecheck, lint, `bash scripts/check.sh`. Own files only: if you need the other's file, tell me.
**Commands:** short plain ones; no heredoc, no `sed` or `perl` for edits, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; files only with your edit tool; output only in `data/` of your folder. A dcg block: stop that step, report code and command, no other way. No install, container, pull request, push to `main`, force-push; no change in `packages/shared`. The repository is public: no personal details. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`; leave untracked files of others alone.
Trailer `Co-Authored-By: Gemini Helium <noreply@google.com>`. Push WIP every 30 minutes. Text `data/pr-t048-a7n-body.md` or `data/pr-t052-a7p-body.md`.
**Before you build:** which test of ours shows each MAJOR red, and what is unclear with your recommendation, in at most 12 lines; then wait for my go.
