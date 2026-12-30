"""Round 4 (Opus): runs programs of this folder side by side, so that the test lock is held only once and for a short time.

  flock -w 7000 /tmp/yaarian-tests-a.lock python3 -I data/h9b-review4/side_by_side.py "delta.py ids" "probe.py start" ...
"""
import concurrent.futures
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent


def run(text):
    name, *rest = text.split()
    began = time.monotonic()
    ran = subprocess.run([sys.executable, "-I", str(HERE / name), *rest], cwd=HERE.parents[1], text=True,
                         stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    return f"#### {text}: exit {ran.returncode} in {time.monotonic() - began:.0f} s\n{ran.stdout}"


with concurrent.futures.ThreadPoolExecutor(8) as pool:
    for output in pool.map(run, sys.argv[1:]):
        print(output, flush=True)
