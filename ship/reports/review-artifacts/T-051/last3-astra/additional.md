| Fault | Source | Target suites | Loaded | Result |
|---|---|---|---|---|
| setupListener | screens/ProfileSetupScreen.tsx 32 32 | l6AskedAlready, b9Fixes | True | RED F-T-055-101 & 103: hardware back asks when dirty and dismisses keyboard; waits while saving |
| dirtyWrite | SignedInApp.tsx 132 132 | l6AskedAlready, b9Fixes | True | RED F-T-055-158: typing the first letter and tapping a tab in one batch asks before leaving |
| dirtyStart | SignedInApp.tsx 130 130 | l6AskedAlready, b9Fixes | True | GREEN |
| failLate | screens/DiscoveryScreen.tsx 100 100 | a7qSearchMeet, a7pAnswersAndFinger | True | RED F-T-052-496: Browse fails while an older refresh is out › S1a: refresh out, Browse fails, then refre |
| waitError | screens/DiscoveryScreen.tsx 97 97 | a7qSearchMeet, a7pAnswersAndFinger | True | GREEN |
| blankWarning | screens/ProfileScreen.tsx 46 46 | l6AskedAlready, l5HeldPress, b9Fixes | True | RED F-T-054-73: outgoing pending request hides offers, ending restores them, and conflict shows the sent |
| missingApiGuard | screens/ProfileScreen.tsx 86 86 | l6AskedAlready, l5HeldPress, b9Fixes | True | RED F-T-054-91: a held Send press whose effective hello changes before release sends nothing |
| outgoingToken | screens/ProfileScreen.tsx 87 87 | l6AskedAlready, l5HeldPress, b9Fixes | True | GREEN |
| outgoingRead | screens/ProfileScreen.tsx 88 96 | l6AskedAlready, l5HeldPress, b9Fixes | True | RED F-T-054-73: outgoing pending request hides offers, ending restores them, and conflict shows the sent |
| failedCheck | screens/ProfileScreen.tsx 96 96 | l6AskedAlready, l5HeldPress, b9Fixes | True | GREEN |
| realFailure | screens/ProfileScreen.tsx 143 143 | l6AskedAlready, l5HeldPress, b9Fixes | True | RED F-T-054-72, 73, 74: notice sits above list, chips disabled while sending, nothing offered after send |
| holdAsk | screens/ProfileScreen.tsx 239 242 | b9bFaults | True | RED F-T-054-75 (33): question preview stands above Send this question |
| holdHello | screens/ProfileScreen.tsx 256 259 | l6AskedAlready, l5HeldPress, b9Fixes | True | RED F-T-054-91: a held Send press whose effective hello changes before release sends nothing |
| deadRecheck | screens/DiscoveryScreen.tsx 89 89 | a7qSearchMeet, a7pAnswersAndFinger | True | RED F-T-052-457 (416): skipped refresh while Browse is out is made up (2 reads total) › makes up the ski |
| failFull | screens/DiscoveryScreen.tsx 94 106 | a7qSearchMeet, a7pAnswersAndFinger | True | RED F-T-052-496: Browse fails while an older refresh is out › S1a: refresh out, Browse fails, then refre |
| missMark | session/authController.ts 422 422 | a7n2LateRefusal | True | GREEN |
| liftOnOpen | session/authController.ts 344 344 | a7n2LateRefusal, a7k2ClockAndWalk | True | GREEN |
| noGuardBack | screens/ProfileSetupScreen.tsx 138 138 | l6AskedAlready, b9Fixes | True | RED F-T-055-101 & 103: hardware back asks when dirty and dismisses keyboard; waits while saving |
| deadConfirm | ui/ReportPanel.tsx 372 372 | a7nReportAndBlock, walk | True | RED registers, finds people, asks, answers, chats, reports and blocks |
