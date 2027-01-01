# T-027 review A, D-645

The verdicts and numbered findings are in result.json. All changes live in this ignored directory. Test inputs for previous findings are the original delta-first, delta-second and zzProbe3O files, copied without edits. checks.ts adds cases to the same harness. Use prepare.py from this folder's original location in the worktree to reconstruct copies with existing dependencies.

    python3 data/unfriend-app-review4/prepare.py

first is 59219163a, firstold is ca78fb806, second is 45facc108 and before is 1ca328f4e. prepare.py checks that the ordered added and removed lines including paths agree across both pairs of merge deltas. git show --remerge-diff 4128c511c failed with “error: unable to create temporary object directory”, without a guard code. That check was stopped.

## 482

From second/apps/mobile, then before/apps/mobile, run

    flock -w 7000 /tmp/yaarian-tests-b.lock npm test -- --runInBand --runTestsByPath __tests__/extra4.test.ts -t '482:'

The same-phone case actually sends a new request after the removal deadline and a complete negative list. The old DELETE response is still pending. GET requests returns the newer acceptance, GET friends remains pending, the profile records known friendship and clears the sent marker. Back, then the old 204, then reopen with the new reads still pending for 700 ms. Current shows the offer and omits the warning. No second send or actual block is needed. The warning returns once good answers are released. Before passes all three. Current fails this and the failed-read case without a matching listed friend. A matching new list protects it. On first and firstold use the same command with -t '482: remembered'. Both cases lose Block's warning on first, both pass on firstold. The separate profile work in #289 accounts for the difference in offers.

From worktree root

    flock -w 7000 /tmp/yaarian-tests-b.lock python3 data/unfriend-app-review4/isolate.py

See current.txt and priorGuard.txt. Changing only the import and condition guarding forgetFriend restores all three cases but reopens 434/443. The prior requirement is in unfriend-app-fix-brief.md 345/365 and unfriend-app-fix2-brief.md 383. The fix3 instruction to forget on every success is implemented. The regression affects a different friendship with the same account. Scope this forgetting to the old friendship using membership evidence, for example a newer accepted request's creation date compared with the removed friendship's since. Keep the original and replacement probes together.

## 481 and controls

    flock -w 7000 /tmp/yaarian-tests-b.lock python3 data/unfriend-app-review4/mutations.py

faults.json records 12 caught faults and two survivors. isolate.py shows both survivors fail the earlier omission cases (equal.txt and answered.txt). On both current heads, extra4.test.ts with -t '481:|fresh omission|two remounts' passes five cases. Back and the failure issue distinct reads, checked by count. LoaderStore.reload always starts a read. joinedRefresh joins other work, leaving friends immediate. No independent production path sets failure words without a number. Plain success and chat-gone notices never meet the failure conversion condition. An omitted number mutation was caught. A remount uses the same scope.api even after the test spy is restored, and existing app callers neither prepare nor remount. Both added 382 tests reject their mutations.

## Other runs

On second/apps/mobile the following passed 169 tests.

    flock -w 7000 /tmp/yaarian-tests-b.lock npm test -- --runInBand --runTestsByPath __tests__/unfriend.test.ts __tests__/unfriendAskAgain.test.ts __tests__/f5App.test.ts __tests__/f5bApp.test.ts __tests__/f5cApp.test.ts __tests__/f9ProfileLines.test.ts __tests__/openChatGone.test.ts

    flock -w 7000 /tmp/yaarian-tests-b.lock npm test -- --runInBand --runTestsByPath __tests__/delta.test.ts __tests__/zzProbe3O.test.ts __tests__/unfriend.test.ts __tests__/unfriendAskAgain.test.ts

94 passed, three red. Two are 444. The third is the Q5 manual close of the scope with the profile still mounted, starting one extra friends read and one requests read. Identical failure on before. This is outside this pass. The separate 491 probe is red before and after, with the list correct and the second success notice missing. No upgrade. On first, old profile revisit still fails (also firstold), because the original profile also remembers an accepted request as asked. Both accepted-request reread variants and the delta revisit pass on second.

No device, real network, full suite, CI, typecheck, lint, containers or database.
