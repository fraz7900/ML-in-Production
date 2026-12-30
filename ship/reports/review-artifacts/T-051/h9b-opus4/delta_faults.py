"""Round 4 (Opus): each repaired line taken back once, the faults of the last round again, and the quick cases on a slow
computer. Every fault lives in a temporary copy, never in the tracked file. Uses attempt() of faults.py (unchanged).

  flock -w 7000 /tmp/yaarian-tests-a.lock python3 -I data/h9b-review4/delta_faults.py faults
  flock -w 7000 /tmp/yaarian-tests-a.lock python3 -I data/h9b-review4/delta_faults.py slow
"""
import concurrent.futures
import importlib.util
import os
import re
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("faults", HERE / "faults.py")
faults = importlib.util.module_from_spec(spec)
spec.loader.exec_module(faults)
LAST = "83cf89fe1275099fa1170b3409681a69d4f6c54e"
HELPER = "--test-name-pattern=helper that ignores TERM"
QUICK = f"--test-skip-pattern={faults.SLOW}|{faults.DEFAULT}"
NEW_LINE = '[ -z "$term" ] || kill -TERM "$job"\n'
MODE = "=~ ^[0-9]{1,4}\\ [0-7]*00$ ]]"

# The repaired lines, each taken back once.
BACK = [
    ("1200: the new line taken out", NEW_LINE, "", QUICK),
    ("1200: the guard in the trap taken out", '[ -z "$job" ] || kill -TERM "$job"\' TERM', 'kill -TERM "$job"\' TERM', QUICK),
    ("1200: the trap forgets the TERM", "trap 'term=1; ", "trap '", QUICK),
    ("1201: +e taken out", "set +e -uo", "set -uo", QUICK),
    ("1201: +e taken out", "set +e -uo", "set -uo", HELPER),
    ("1120: any size", MODE, "=~ ^[0-9]+\\ [0-7]*00$ ]]", QUICK),
    ("1120: five digits", MODE, "=~ ^[0-9]{1,5}\\ [0-7]*00$ ]]", QUICK),
    ("1191: the body is not thrown away", " -o /dev/null", "", QUICK),
    ("1202: no project flock", " && flock -n 9", "", QUICK),
]
# The last round's list, with the lines that have changed since then.
CHANGED = {
    "TERM is not passed on": ("trap 'term=1; [ -z \"$job\" ] || kill -TERM \"$job\"' TERM\n", ""),
    "1103: 640 counts": (MODE, "=~ ^[0-9]{1,4}\\ [0-7]*[04]0$ ]]"),
    "1103: 604 counts": (MODE, "=~ ^[0-9]{1,4}\\ [0-7]*0[04]$ ]]"),
}


def old_script(pattern):
    """look.sh of the last head against the test of this head: which cases are red?"""
    now = faults.show(None, "infra/server/look.sh")
    before = faults.show(LAST, "infra/server/look.sh")
    return faults.attempt("look.sh of the last head", now, before, [pattern])


def run_faults():
    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        waiting = [pool.submit(faults.attempt, name, old, new, [pattern]) for name, old, new, pattern in BACK]
        waiting += [pool.submit(old_script, pattern) for pattern in [QUICK, HELPER]]
        waiting += [pool.submit(faults.attempt, name, *CHANGED.get(name, (old, new)), [QUICK]) for name, old, new in faults.FAST]
        waiting += [pool.submit(faults.attempt, *fault, [f"--test-name-pattern={faults.SLOW}"]) for fault in faults.SLOW_FAULTS]
        for one in waiting:
            print(one.result(), flush=True)
    for fault in faults.DEFAULT_FAULTS:
        print(faults.attempt(*fault, [f"--test-name-pattern={faults.DEFAULT}"]), flush=True)
    print(faults.attempt("no fault, the default lock held for 30 s", "", "", [f"--test-name-pattern={faults.DEFAULT}"],
                         held="/run/lock/yaarian-server-look.lock"), flush=True)


def slow():
    """The quick cases, six copies side by side on one processor core that a busy loop also uses."""
    os.sched_setaffinity(0, {15})
    busy = subprocess.Popen([sys.executable, "-c", "while True: pass"])
    try:
        for round_ in range(2):
            with concurrent.futures.ThreadPoolExecutor(6) as pool:
                for line in pool.map(lambda n: faults.attempt(f"no fault, copy {n}", "", "", [QUICK]), range(6)):
                    print(line, flush=True)
    finally:
        busy.kill()
        busy.wait()


if __name__ == "__main__":
    {"faults": run_faults, "slow": slow}[sys.argv[1]]()
