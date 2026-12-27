# Astra review at dbf1cbef99539490449b8861148be4484bffe643

Keep this directory at data/f8b-s in a worktree with the mobile dependencies already available. From the worktree root run

```sh
bash data/f8b-s/run.sh head app __tests__/f5hApp.test.ts
bash data/f8b-s/run.sh head inherit __tests__/f5hApp.test.ts
bash data/f8b-s/run.sh head none __tests__/f8ReportWords.test.ts __tests__/f8bReportWords.test.ts __tests__/f9ProfileLines.test.ts
python3 -B data/f8b-s/flows.py
python3 -B data/f8b-s/steps.py clean 964d5afd 31510086
python3 -B data/f8b-s/faults.py
cd data/f8b-s
python3 -B -c 'from steps import check
check("opus","clean",["w","x"])
for m in ["clean","964d5afd"]:
 check("profile-replays-"+m,m,["q1","q4","probe"],"P6 friend|P7 their|Q4c lines|older list from another profile")
check("guards","clean",["a7nReportAndBlock","a7sRefusalAndOutbox","a7sRound2","a7uRound2","a7uLastSmall","f5App"],"579")
check("before-f8b","31510086",["f8bReportWords"])
check("before-f9","964d5afd",["f9ProfileLines"])'
```

The original Astra files run in the f5hApp host. The extended cases append report.ts and profile.ts in memory to f8bReportWords and f9ProfileLines. The flows script reads the four changed production files at both prior revisions. The comparison tests keep the same harness and substitute only those files. Every run uses Jest in band without its cache. See the logs for individual assertions and trace.log for execution marks.

The four original Opus R4a assertions expect an empty draft after Close. The accepted behavior retains the space edit. The committed R4a tests check that decision. Other failures in flows and extra are the comparisons described in the findings. The two-profile cases simulate independent mounts. No live backend, device or native screen reader was used.

The merge parents are df9cfd01 and 031918e8 with common base 964d5afd. Comparing recursive git ls-tree entries by path, mode, type and object ID showed the head delta was the disjoint union of the parents' four and three paths.
