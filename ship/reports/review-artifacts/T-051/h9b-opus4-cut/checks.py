"""Round 4 (Opus): the whole look.test.ts, typecheck and lint of the changed file, side by side, tracked files as they are.

  flock -w 7000 /tmp/yaarian-tests-a.lock python3 -I data/h9b-review4/checks.py
"""
import concurrent.futures
import subprocess
import time
from pathlib import Path

YAARIAN = Path(__file__).resolve().parents[2] / "projects/yaarian"
JOBS = {
    "look.test.ts": ["npx", "--no-install", "tsx", "scripts/look.test.ts"],
    "typecheck": ["npm", "run", "typecheck"],
    "lint of the changed file": ["npx", "--no-install", "eslint", "scripts/look.test.ts"],
}


def run(job: tuple[str, list[str]]) -> str:
    name, command = job
    began = time.monotonic()
    ran = subprocess.run(command, cwd=YAARIAN, text=True, capture_output=True)
    tail = "\n".join((ran.stdout + ran.stderr).splitlines()[-32 if "test" in name else -3:])
    return f"== {name}: exit {ran.returncode} in {time.monotonic() - began:.0f} s\n{tail}"


with concurrent.futures.ThreadPoolExecutor(3) as pool:
    for line in pool.map(run, JOBS.items()):
        print(line, flush=True)
