"""Reviewer O: runs named test files in one scratch copy: run.py COPY FILE... Prints a short result."""
from pathlib import Path
import re
import subprocess
import sys

SCRATCH = Path(__file__).resolve().parent
JEST = SCRATCH.parents[1] / "projects/yaarian/node_modules/jest/bin/jest.js"
copy, *names = sys.argv[1:]
done = subprocess.run(
    ["node", str(JEST), "--maxWorkers=2", "--verbose", "--runTestsByPath", *[f"__tests__/{name}.test.ts" for name in names]],
    cwd=SCRATCH / copy / "apps/mobile", capture_output=True, text=True, timeout=570,
)
out = done.stdout + done.stderr
for line in out.splitlines():
    if re.search(r"^\s*✕|^\s*(PASS|FAIL) |^Tests:|^Test Suites:|Cannot find|SyntaxError|SEEN", line):
        print(line)
for block in re.split(r"\n(?=  ● )", out)[1:]:
    print("\n".join(block.splitlines()[:22]))
    print("-----")
print("exit", done.returncode)
