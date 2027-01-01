"""Reviewer O, round 4: runs named test files in one scratch copy: run.py HEAD FILE... [-t PATTERN]. Prints a short result."""
from pathlib import Path
import re
import subprocess
import sys

SCRATCH = Path(__file__).resolve().parent
JEST = SCRATCH.parents[1] / "projects/yaarian/node_modules/jest/bin/jest.js"
head, *rest = sys.argv[1:]
pattern = []
if "-t" in rest:
    at = rest.index("-t")
    pattern = ["-t", rest[at + 1]]
    rest = rest[:at]
files = [f"__tests__/{name}.test.ts" for name in rest]
done = subprocess.run(
    ["node", str(JEST), "--maxWorkers=2", "--verbose", *pattern, "--runTestsByPath", *files],
    cwd=SCRATCH / head / "apps/mobile", capture_output=True, text=True, timeout=580,
)
out = done.stdout + done.stderr
for line in out.splitlines():
    if re.search(r"^\s*✕|^\s*(PASS|FAIL) |^Tests:|^Test Suites:|Cannot find|SyntaxError", line):
        print(line)
for block in re.split(r"\n(?=  ● )", out)[1:]:
    print("\n".join(block.splitlines()[:24]))
    print("-----")
print("exit", done.returncode)
