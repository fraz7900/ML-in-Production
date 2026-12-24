"""Prints the findings of a review file. Usage: show_findings.py FILE [open]"""
import json
import sys

data = json.load(open(sys.argv[1], encoding="utf8"))
only_open = len(sys.argv) > 2
print("SUMMARY:", data.get("summary"), "\n")
for f in data["findings"]:
    if only_open and str(f.get("status")) in ("fixed", "closed"):
        continue
    print(f["id"], f.get("severity"), f.get("class"), f.get("status"), f"{f.get('file')}:{f.get('line')}")
    print("  T:", f.get("title"))
    print("  E:", str(f.get("evidence"))[:1500])
    print("  test:", str(f.get("test"))[:300], "\n")
