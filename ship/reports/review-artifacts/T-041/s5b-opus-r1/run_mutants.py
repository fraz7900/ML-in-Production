"""Run the named breakages (after the test files, separated by --) and print what turned red."""
import os
import re
import subprocess
import sys

D = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t041-s5b-opus-r1b"
CWD = D + "/head/projects/yaarian/services/backend"
split = sys.argv.index("--")
tests, names = sys.argv[1:split], sys.argv[split + 1:]

for name in names:
    run = subprocess.run(["npx", "vitest", "run", "--config", D + "/vitest.mjs", *tests], cwd=CWD,
                         env={**os.environ, "MUTANT": name, "SIDE": "head", "NO_COLOR": "1"},
                         capture_output=True, text=True, timeout=170)
    text = run.stdout + run.stderr
    failed = sorted(set(re.findall(r"^\s*FAIL\s+(.*)$", text, re.M)))
    print(name, "applied" if f"MUTANT {name} applied" in text else "NOT APPLIED", "| exit", run.returncode, "|", re.findall(r"Tests\s+.*$", text, re.M))
    for line in failed:
        print("    ", line[-150:])
