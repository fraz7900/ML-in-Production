"""From PR head, run gh pr view 32 --json body --jq .body | python3 /path/to/F-T-003-1.py"""
import re
import sys
import tomllib
from pathlib import Path

pins = tomllib.loads(Path("pyproject.toml").read_text())["dependency-groups"]["gpu"]
report = re.split(r"^## ", sys.stdin.read().split("## Dependency report", 1)[1], flags=re.M)[0]
rows = [[cell.strip(" `*") for cell in line.strip().strip("|").split("|")]
        for line in report.splitlines() if line.strip().startswith("|")]
errors = []
for pin in pins:
    name, version = pin.split("==")
    record = next((row for row in rows if name in row and version in row), None)
    if record is None:
        errors.append(f"{pin} has no dependency row")
    elif len(record) < 10 or not re.search(r"\d+", record[5]):
        errors.append(f"{pin} has no maintainer count")
assert not errors, errors
