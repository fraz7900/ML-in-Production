#!/usr/bin/python3 -I
"""kill -9 on the recorder's program: which stand-in adb processes stay? Ends only the ones it started itself."""
import os
import signal
import subprocess
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
TSX = HERE.parents[1] / "projects/yaarian/node_modules/tsx/dist/loader.mjs"


def alive(pid):
    try:
        return Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[0] != "Z"
    except FileNotFoundError:
        return False


for mode in ("good", "logcat-goes-deaf"):
    child = subprocess.Popen(["node", "--import", str(TSX), str(HERE / "real.ts"), mode, "60000"], stdout=subprocess.DEVNULL)
    time.sleep(6)
    child.kill()
    child.wait()
    log = HERE / "out" / f"{mode}-{child.pid}" / "adb.log"
    for wait in (0.1, 3):
        time.sleep(wait)
        rows = [line.split() for line in log.read_text().splitlines()]
        left = [(int(r[1]), " ".join(r[4:5])) for r in rows if r[2] == "begin" and alive(int(r[1]))]
        print(f"{mode}: {wait} s after kill -9: {left}")
    for pid, _ in left:
        os.kill(pid, signal.SIGKILL)
