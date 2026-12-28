"""T-052 S1 fix3: repeated runs on one database. No file is changed.

Usage: python3 runs.py beside   (five runs, the map test with f6b-hold, 2 workers)
       python3 runs.py pair     (five times two map tests started together, 1 worker each)
"""
import os
import re
import subprocess
import sys
from pathlib import Path

scratch = Path(__file__).resolve().parent
backend = scratch.parents[1] / "projects/yaarian/services/backend"
MAP = "src/safety/erase/map.test.ts"


def start(workers, *files):
    env = {key: value for key, value in os.environ.items() if key not in ("DATABASE_URL", "REDIS_URL")}
    env = {**env, "YAARIAN_TEST_DATABASE": "yaarian_t052s1f3_test", "NO_COLOR": "1"}
    return subprocess.Popen(
        ["../../node_modules/.bin/vitest", "run", "--no-fsModuleCache", f"--maxWorkers={workers}", *files], cwd=backend,
        env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)


def report(tag, process):
    out = process.communicate()[0]
    (scratch / f"{tag}.log").write_text(out)
    tests = re.search(r"^\s*Tests\s+(.*)$", out, re.M)
    print(f"{tag}: exit {process.returncode} | {tests.group(1) if tests else 'NO RUN'}", flush=True)


for number in range(1, 6):
    if sys.argv[1] == "beside":
        report(f"beside-{number}", start(2, "src/safety/erase/f6b-hold.test.ts", MAP))
    else:
        first, second = start(1, MAP), start(1, MAP)
        report(f"pair-{number}-a", first)
        report(f"pair-{number}-b", second)
