"""Mutation driver for the PR #162 round-2 review. Mutates only the scratch copy under data/r2 and restores it afterwards.

usage: python3 -I mut.py <label> <file-rel-to-backend> <old> <new> <test-file>...
`old` must occur exactly once; `new` replaces it. Prints one result line per test file.
"""
import re
import subprocess
import sys
from pathlib import Path

BACKEND = Path("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-029-s5a-r2-opus/data/r2/yaarian/services/backend")
VITEST = BACKEND / "../../node_modules/.bin/vitest"

label, rel, old, new, *tests = sys.argv[1:]
target = BACKEND / rel
original = target.read_text()
if original.count(old) != 1:
    print(f"{label}: MUTATION NOT APPLIED (count={original.count(old)})")
    sys.exit(2)
try:
    target.write_text(original.replace(old, new))
    for test in tests:
        result = subprocess.run([str(VITEST), "run", test], cwd=BACKEND, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        summary = " ".join(line.strip() for line in result.stdout.splitlines() if re.match(r"\s+Tests\s", line))
        print(f"{label} | {test} | rc={result.returncode} | {summary}")
        errors = [line.strip()[:200] for line in result.stdout.splitlines() if re.search(r"AssertionError|Error:|×", line)]
        for line in errors[:4]:
            print(f"    {line}")
finally:
    target.write_text(original)
