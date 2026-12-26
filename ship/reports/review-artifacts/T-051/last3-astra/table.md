| Fault | Source | Target suites | Loaded | Result |
|---|---|---|---|---|
| lift | session/authController.ts 432 432 | a7n2LateRefusal | True | RED 565: slow 403 suspended arriving 3000 ms late after lift does not bar active person |
| form | ui/ReportPanel.tsx 306 306 | a7nReportAndBlock, walk | True | RED k6: a form open from its first drawing (Report message) guards Send report for 500 ms |
| frame | events/serverEvents.ts 27 26 | b10LatePoints, b8Guards | True | RED 151: real server v1 frame without occurredAt keeps unknown introPromptId for received and updated |
| dirty | SignedInApp.tsx 130 133 | l6AskedAlready, b9Fixes | True | RED F-T-055-158: typing the first letter and tapping a tab in one batch asks before leaving |
| dirty138 | SignedInApp.tsx 138 138 | l6AskedAlready, b9Fixes | True | GREEN |
| dirty157 | SignedInApp.tsx 157 157 | l6AskedAlready, b9Fixes | True | GREEN |
| dirty460 | SignedInApp.tsx 460 460 | l6AskedAlready, b9Fixes | True | RED F-T-055-158: typing the first letter and tapping a tab in one batch asks before leaving |
| tab | SignedInApp.tsx 494 494 | l6AskedAlready, b9Fixes | True | RED F-T-055-158: typing the first letter and tapping a tab in one batch asks before leaving |
| back | screens/ProfileSetupScreen.tsx 138 138 | l6AskedAlready, b9Fixes | True | RED F-T-055-191: first profile set-up without onBack registers no BackHandler listener |
| loadOK | hooks/loaderStore.ts 65 70 | a7qSearchMeet | True | RED F-T-052-498: LoaderStore.loading is true iff inFlight.size > 0 › S4a & S4b: clears loading when an o |
| loadFail | hooks/loaderStore.ts 82 86 | a7qSearchMeet | True | RED F-T-052-498: LoaderStore.loading is true iff inFlight.size > 0 › S4a & S4b: clears loading when an o |
| search64 | screens/DiscoveryScreen.tsx 64 64 | a7qSearchMeet, a7pAnswersAndFinger | True | GREEN |
| search78 | screens/DiscoveryScreen.tsx 78 78 | a7qSearchMeet, a7pAnswersAndFinger | True | GREEN |
| search81 | screens/DiscoveryScreen.tsx 81 81 | a7qSearchMeet, a7pAnswersAndFinger | True | GREEN |
| search84 | screens/DiscoveryScreen.tsx 84 84 | a7qSearchMeet, a7pAnswersAndFinger | True | GREEN |
| search96 | screens/DiscoveryScreen.tsx 96 96 | a7qSearchMeet, a7pAnswersAndFinger | True | RED F-T-052-496: Browse fails while an older refresh is out › S1b: after S1a, the next refresh reads the |
| search98 | screens/DiscoveryScreen.tsx 98 98 | a7qSearchMeet, a7pAnswersAndFinger | True | GREEN |
| search99 | screens/DiscoveryScreen.tsx 99 99 | a7qSearchMeet, a7pAnswersAndFinger | True | RED F-T-052-496: Browse fails while an older refresh is out › S1d: Browse tapped twice, second fails, th |
| search101 | screens/DiscoveryScreen.tsx 101 101 | a7qSearchMeet, a7pAnswersAndFinger | True | RED F-T-052-496: Browse fails while an older refresh is out › S1a: refresh out, Browse fails, then refre |
| search104 | screens/DiscoveryScreen.tsx 104 104 | a7qSearchMeet, a7pAnswersAndFinger | True | GREEN |
| search105 | screens/DiscoveryScreen.tsx 105 105 | a7qSearchMeet, a7pAnswersAndFinger | True | GREEN |
| search126 | screens/DiscoveryScreen.tsx 126 126 | a7qSearchMeet, a7pAnswersAndFinger | True | GREEN |
| search127 | screens/DiscoveryScreen.tsx 127 127 | a7qSearchMeet, a7pAnswersAndFinger | True | RED F-T-052-497: Show more overtaken refresh never drops a person › S2: refresh out, Show more tapped, r |
| search129 | screens/DiscoveryScreen.tsx 129 129 | a7qSearchMeet, a7pAnswersAndFinger | True | GREEN |
| search133 | screens/DiscoveryScreen.tsx 133 133 | a7qSearchMeet, a7pAnswersAndFinger | True | RED F-T-052-496: Browse fails while an older refresh is out › S1a: refresh out, Browse fails, then refre |
| search134 | screens/DiscoveryScreen.tsx 134 134 | a7qSearchMeet, a7pAnswersAndFinger | True | GREEN |
| defer | screens/DiscoveryScreen.tsx 124 128 | a7qSearchMeet, a7pAnswersAndFinger | True | RED F-T-052-497: Show more overtaken refresh never drops a person › S2: refresh out, Show more tapped, r |
| newest | screens/DiscoveryScreen.tsx 94 94 | a7qSearchMeet, a7pAnswersAndFinger | True | GREEN |
| fail | screens/DiscoveryScreen.tsx 95 95 | a7qSearchMeet, a7pAnswersAndFinger | True | GREEN |
| due | screens/DiscoveryScreen.tsx 103 103 | a7qSearchMeet, a7pAnswersAndFinger | True | GREEN |
| pending | screens/DiscoveryScreen.tsx 132 132 | a7qSearchMeet, a7pAnswersAndFinger | True | GREEN |
| profile91 | screens/ProfileScreen.tsx 91 91 | l6AskedAlready, l5HeldPress, b9Fixes | True | GREEN |
| profile93 | screens/ProfileScreen.tsx 93 93 | l6AskedAlready, l5HeldPress, b9Fixes | True | RED F-T-054-73: outgoing pending request hides offers, ending restores them, and conflict shows the sent |
| profile94 | screens/ProfileScreen.tsx 94 94 | l6AskedAlready, l5HeldPress, b9Fixes | True | GREEN |
| profile112 | screens/ProfileScreen.tsx 112 112 | l6AskedAlready, l5HeldPress, b9Fixes | True | RED F-T-054-73: outgoing pending request hides offers, ending restores them, and conflict shows the sent |
| profile132 | screens/ProfileScreen.tsx 132 132 | l6AskedAlready, l5HeldPress, b9Fixes | True | GREEN |
| profile138 | screens/ProfileScreen.tsx 138 138 | l6AskedAlready, l5HeldPress, b9Fixes | True | GREEN |
| profile139 | screens/ProfileScreen.tsx 139 139 | l6AskedAlready, l5HeldPress, b9Fixes | True | RED F-T-054-73: outgoing pending request hides offers, ending restores them, and conflict shows the sent |
| profile140 | screens/ProfileScreen.tsx 140 140 | l6AskedAlready, l5HeldPress, b9Fixes | True | GREEN |
| profile141 | screens/ProfileScreen.tsx 141 141 | l6AskedAlready, l5HeldPress, b9Fixes | True | GREEN |
| profile240 | screens/ProfileScreen.tsx 240 240 | l6AskedAlready, l5HeldPress, b9Fixes | True | GREEN |
| profile257 | screens/ProfileScreen.tsx 257 257 | l6AskedAlready, l5HeldPress, b9Fixes | True | RED F-T-054-106: after a touch starts on Send and choice changes, first screen-reader activation sends |
| status | screens/ProfileScreen.tsx 92 92 | l6AskedAlready, l5HeldPress, b9Fixes | True | RED F-T-054-73: outgoing pending request hides offers, ending restores them, and conflict shows the sent |
| conflict | screens/ProfileScreen.tsx 137 144 | l6AskedAlready, l5HeldPress, b9Fixes | True | RED F-T-054-73: outgoing pending request hides offers, ending restores them, and conflict shows the sent |
| notice | screens/ProfileScreen.tsx 184 184 | l6AskedAlready, l5HeldPress, b9Fixes | True | RED F-T-054-73: outgoing pending request hides offers, ending restores them, and conflict shows the sent |
| hugeTabText | SignedInApp.tsx 519 519 | l6AskedAlready, b9Fixes | True | RED F-T-054-75: tab words stay normal size, Field reserves focus border, and Choose an intro heading sho |
