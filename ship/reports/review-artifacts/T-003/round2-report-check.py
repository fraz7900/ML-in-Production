"""At PR head, gh pr view 32 --json body --jq .body | python3 /path/to/round2-report-check.py
Check the PR as submitted against PROJECT.md Dependencies. Human exceptions require separate ledger verification.
"""
import re
import sys
import tomllib
from pathlib import Path

pins = tomllib.loads(Path("pyproject.toml").read_text())["dependency-groups"]["gpu"]
report = re.split(r"^## ", sys.stdin.read().split("## Dependency report", 1)[1], flags=re.M)[0]
rows = [[cell.strip(" `*") for cell in line.strip().strip("|").split("|")]
        for line in report.splitlines() if line.strip().startswith("|")][2:]
assert len(rows) == len(pins)
errors = []
for pin in pins:
    name, version = pin.split("==")
    row, = [r for r in rows if r[1:3] == [name, version]]
    assert len(row) == 10 and all(row)
    print(pin, len(row), row[5].split(".")[0])
    if re.search(r"not obtainable|not a maintainer count|unavailable|unknown", row[5], re.I) or not re.search(r"\d+", row[5]):
        errors.append(pin)
assert not errors, f"Missing maintainer count, check for recorded human exception: {errors}"
