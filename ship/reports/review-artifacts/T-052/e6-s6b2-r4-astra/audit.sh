#!/bin/bash
set -eu
git status --short
git rev-parse HEAD
cd data/t052-s6r4-a
python3 -c '
import json,re,pathlib
d=json.load(open("result.json"))
for s in d["slices"]:
 print(s["slice"],s["verdict"],[(f["id"],f["status"]) for f in s["findings"]])
 assert not any(f["severity"]!="MINOR" and f["status"]=="open" and f["class"] in ["new","regression"] for f in s["findings"])
log=pathlib.Path("probes.log").read_text()
observed=re.findall("observed: .(.*?).,",log)
times=re.findall("statement time (.*)",log)
print("observer and statement matches",len(set(times)&set(observed)),len(times),len(observed))
print("probes",re.findall(r"LOADED (\w+) report.test.ts",log))
'
grep -E 'Test Files|Tests  ' a.log b.log
du -sh .
