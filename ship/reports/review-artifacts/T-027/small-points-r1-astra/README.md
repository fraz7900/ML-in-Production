# T-027 reviewer A

From the worktree root at 3146d4fd8, run one of the following commands. The preparer copies mobile sources to ignored scratch, links the existing dependencies, and prints the file and test filter. It never changes project sources. Run only one prepared case at a time.

```
node data/app-small-points-review/check.cjs probe
node data/app-small-points-review/check.cjs probe-profile
```

Then use the working directory data/app-small-points-review/scratch/apps/mobile. Run the first command for probe or the second for probe-profile.

```
flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/jest --runInBand --runTestsByPath __tests__/unfriend.test.ts -t 'review A'
flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/jest --runInBand --runTestsByPath __tests__/f9ProfileLines.test.ts -t 'review A'
```

The chat results were six failed assertions (531, 533 both variants, 535, 536, 537), three passed (532, 534, 538). All three profile probes passed. 536 isolates the retry callback, excluding independent foreground sync.

For mutations replace probe with one key below, then run the corresponding locked command in the scratch mobile directory with the printed file and filter. Each preparation starts from head. Running the preparer without an argument restores the scratch copy.

| Key | Mutation | Observed |
| --- | --- | --- |
| A | hide send failure behind history | red at 773 |
| A-keep | omit history retention | red at 779 |
| A-once | omit deduplication | red at 783 |
| A-persist | never clear the remembered history error | green |
| A-count | assert a second history GET | red, only one GET |
| 471 | omit the closure read number | red at 804 |
| 491 | inherit said on retry | red at 828 after tab change |
| 491-late | omit same-ID unmark | red at 846 |
| 491-new | unmark on replacement ID too | red at 862 |
| 444 | omit conflict memory | both red at 101 and 122 |
| 444-clear | skip clearing conflict on confirmation | both green |
| 472 | allow equality at failure | red at 882 |
| 481 | skip restart while running | red at 895 |
| 492 | ignore removal's request cutoff | red at 302 |

An initial attempt to automate historical comparisons with node data/app-small-points-review/check.cjs mutants returned EPERM at spawnSync git show 6db4e3651b56a425ce9ea8e8fc09ce4f3eee63d3:projects/yaarian/apps/mobile/src/screens/ProfileScreen.tsx. Historical subprocess comparisons stopped there. Classifications use the reviewed git diff and head runs. The saved preparer has no subprocesses.
