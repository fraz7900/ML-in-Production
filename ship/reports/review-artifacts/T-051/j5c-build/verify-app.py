from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import os
import re
import subprocess
import sys


artifacts = Path(__file__).resolve().parent
retry = sys.argv[1:] == ["clean2"]
workspace = artifacts / ("clean2" if retry else "clean") / "projects/yaarian"
mobile = workspace / "apps/mobile"
for relative in ("a7c-check.tmp", "src/screens/EraseFailedScreen.tsx"):
    if (mobile / relative).exists():
        raise SystemExit(f"Untracked source reached the clean archive: {relative}")

scratch = artifacts / ("tmp2" if retry else "tmp")
scratch.mkdir(exist_ok=True)
environment = {**os.environ, "CI": "1", "EXPO_OFFLINE": "1", "TMPDIR": str(scratch), "FORCE_COLOR": "0"}


def run(label, command, *, test=False):
    log = artifacts / f"{label}.log"
    with log.open("w") as output:
        result = subprocess.run(command, cwd=workspace, env=environment, stdout=output, stderr=subprocess.STDOUT)
    if test:
        matches = [line.strip() for line in log.read_text().splitlines()
                   if re.match(r"^\s*(Test Suites:|Tests:|FAIL\s|●\s.*›)", line)]
        for line in matches:
            print(f"{label} {line}", flush=True)
    return result.returncode


def shard(index):
    return run(f"{'app2' if retry else 'app'}-shard-{index}",
               ["npm", "test", "-w", "@yaarian/mobile", "--", "--runInBand", f"--shard={index}/2"], test=True)


if run("build2-shared" if retry else "build-shared", ["npm", "run", "build:shared"]):
    raise SystemExit("Shared build failed. See build-shared.log")
with ThreadPoolExecutor(max_workers=2) as workers:
    results = list(workers.map(shard, [1, 2]))
raise SystemExit(int(any(results)))
