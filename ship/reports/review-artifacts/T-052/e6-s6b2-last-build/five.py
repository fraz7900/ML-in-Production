"""Runs report.test.ts five times, one after the other. To be started behind the lock."""
import subprocess
import sys

COMMAND = ["../../node_modules/.bin/vitest", "run", "--no-fsModuleCache", "--maxWorkers", "2", "--dir", "src",
           "safety/erase/report.test.ts"]
codes = []
for turn in range(1, 6):
    done = subprocess.run(COMMAND, capture_output=True, text=True, timeout=300)
    codes.append(done.returncode)
    summary = [line.strip() for line in done.stdout.splitlines() if line.strip().startswith("Tests ")]
    print(f"run {turn}: exit {done.returncode} {summary}")
    if done.returncode:
        print(done.stdout[-4000:], done.stderr[-2000:])
sys.exit(max(codes))
