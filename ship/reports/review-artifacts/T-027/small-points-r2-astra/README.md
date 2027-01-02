# T-027 reviewer A, round 2

From the worktree root at f9d7977b2 run `node data/app-small-points-delta/prepare.cjs head` with the desired mode in place of head. Each preparation copies fresh mobile sources under scratch and links the installed dependencies. From `data/app-small-points-delta/scratch/apps/mobile` run the command below with the selected pattern, using f9ProfileLines.test.ts for conflict only.

```
flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/jest --runInBand --runTestsByPath __tests__/unfriend.test.ts -t 'review A 531|review A 532|471:|517:|531:'
```

| Mode | Pattern | Result |
| --- | --- | --- |
| head | as above | Five passed. chat.ts matches the original Astra artifact byte for byte. |
| old | `review A 531\|471:` | Both failed on a tappable calm_fox beside the notice. The scratch SignedInApp blob matched 3146d4fd8 at 7388a79057160fea2e6ede3550f827aa3400f647. |
| plus | `517:` | Adding one to the cutoff left zero rows at line 844. |
| history | `the lines of the history` | Omitting setUnread(null) left both errors at line 792 after the additional GET. |
| conflict | `444:` | Omitting conflict clearing in rememberAsked left the neutral line at line 109. The other 444 passed. |
| newId | `531:` | Filtering by person hid the replacement at line 831. |
| extra | `delta ` | All nine cases in extra.ts passed. |
| clean | no test | Restore the scratch files from head. |

The ten unchanged-on-disk suites passed in two locked runs of 130 and 77 tests. From projects/yaarian/apps/mobile run each separately.

```
flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/jest --runInBand --runTestsByPath __tests__/unfriend.test.ts __tests__/f9ProfileLines.test.ts __tests__/openChatGone.test.ts __tests__/unfriendAskAgain.test.ts __tests__/walk.test.ts
flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/jest --runInBand --runTestsByPath __tests__/t041-s5e-name.test.ts __tests__/f5App.test.ts __tests__/f5bApp.test.ts __tests__/f5cApp.test.ts __tests__/l6AskedAlready.test.ts
```

The closure cutoff belongs to the same mounted app as the read counters. Failed reads cannot advance it. LoaderStore ignores older successes after a newer success. Fullness and the open chat still use the raw list. The call layer uses the filtered list for a label, with the handle retained by the runtime. The accepted-question fallback uses shownFriends, while a direct acceptance carries its own friendship.

Only closeGoneChat previously put a nonzero asked on the removal notice. Its same-ID row now needs a strictly newer read to enter replaced. A different ID is immediately eligible. Success in onSettled already has done set. The conversion from a failure still checks asked before changing the text and had no stamp on the converted notice in round 1. The existing 535 limitation therefore remains unchanged. The original deduplication assertion still runs, and the recovery step now distinguishes the send from history. The third profile visit tests remembered state after an explicit outgoing read on the previous visit.
