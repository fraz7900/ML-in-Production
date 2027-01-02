"""Reviewer O, round 2: runs named test files in the scratch copy: run.py FILE... Prints a short result."""
from pathlib import Path
import re
import subprocess
import sys

SCRATCH = Path(__file__).resolve().parent
JEST = SCRATCH.parents[1] / "projects/yaarian/node_modules/jest/bin/jest.js"
done = subprocess.run(
    ["node", str(JEST), "--maxWorkers=2", "--verbose", "--runTestsByPath", *[f"__tests__/{name}.test.ts" for name in sys.argv[1:]]],
    cwd=SCRATCH / "head/apps/mobile", capture_output=True, text=True, timeout=570,
)
out = done.stdout + done.stderr
for line in out.splitlines():
    if re.search(r"^\s*✕|^\s*(PASS|FAIL) |^Tests:|^Test Suites:|Cannot find|SyntaxError|SEEN", line):
        print(line)
for block in re.split(r"\n(?=  ● )", out)[1:]:
    if "console.log" not in block[:40]:
        print("\n".join(block.splitlines()[:26]))
        print("-----")
print("exit", done.returncode)
