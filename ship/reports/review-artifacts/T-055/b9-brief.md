# T-055 b9: the last small points of the form and the profile

L4, b7, b8 and the contract passed. These MINOR points are repaired before the first test because everybody will meet them (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only: `data/reviews/t054-l4-opus-r1.json`, `t055-b7-opus-r1.json`, `t055-b8-opus-r1.json`, each finding with its repair; probes and faults `ship/reports/review-artifacts/T-055/app-last-p/`, README there).

**Branch:** `agent/T-055-b9-small-points` from the head of `agent/T-051-app-last` that you pushed. Two others work at the same time: A7n (`ReportPanel.tsx`, `ChatScreen.tsx`, `appOwner.ts`, `authController.ts`) and A7p (`loaderStore.ts`, `RequestsScreen.tsx`, `DiscoveryScreen.tsx`, `SignedInApp.tsx` around the reads, `practiceCard`, `tapGuard.ts`): leave those files and tell me if you need one.

First commit: 101, 73 and 72 as red tests of our own through the real app.
1. **F-T-055-101** (the first test is on Android): the phone's back button on the open, changed form asks the same question as "Back"; unchanged it goes back; during a saving it waits like "Back". Nowhere does it close the app by surprise.
2. **F-T-054-72:** "Friend request sent." and every error stand where the button was tapped, in sight at every letter size, and are spoken. **73:** after a sent question or hello nothing is offered to the same person any more while that request stands. **74:** while sending, the choice cannot be changed.
3. **F-T-055-102:** the reminder of an update stands in the layout in the chat, at set-up and while waiting, never over anything. **103:** the keyboard goes away when the question comes. **104:** a sentence about a mistake goes as soon as the mistake is gone. **105:** a disabled plain button does not jump; chosen chips can be told apart while saving, by a second sign too.
4. **Tests for the planted faults** of F-T-054-75 and F-T-055-116, 117, 118: a dead edge of a tile, the hello shown while a question goes out, "Leave" to the wrong tab, "open/closed" and the chosen tab said wrongly, dead report reasons when only the report is left, a dead "About you" at set-up.
F-T-055-106 goes to A7p; F-T-055-96 to 99 wait for the next change of the contract; F-T-054-71 stays.

**How this pass is judged:** a point is done when the red test of ours through the real app is green without having been changed; then the reviewer's faults and your own are planted ONE BY ONE, and the text has a table: fault, file and line, test that went red, its message. "Not run" is an honest answer; "covered" without a run is not. No older test is changed to fit the code. What is not done stands at the top of your report.

At most 350 lines with tests; past 430 stop with the cut. One test run at a time, at most 2 workers; NO full app run without my word. Typecheck, lint, `bash scripts/check.sh`. Commands, trailer and the end as in `T-052/a7n-a7p-brief.md`. Text `data/pr-t055-b9-body.md`. If nothing is unclear, say so and begin; else at most 8 lines with your recommendation first.
