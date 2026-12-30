"""Round 4 (Opus): can a case fail by chance? Temporary copies of the unchanged look.sh and look.test.ts.
  flock -w 7000 /tmp/yaarian-tests-a.lock python3 -I data/h9b-review4/stress.py free|core
free: ten copies side by side; core: five copies on one processor core that a busy loop also uses.
In half of the copies the rows of the helper case are the TERM rows only, twenty times over; the others are the quick cases.
"""
import concurrent.futures
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
YAARIAN = HERE.parents[1] / "projects/yaarian"
SCRIPT = (YAARIAN / "infra/server/look.sh").read_text()
TEST = (YAARIAN / "scripts/look.test.ts").read_text()
ROWS = "[false, true].map((term) => ({ program, term }))"
assert TEST.count(ROWS) == 1
MANY = TEST.replace(ROWS, "Array.from({ length: 10 }, () => ({ program, term: true }))")
HELPER = "--test-name-pattern=helper that ignores TERM"
QUICK = "--test-skip-pattern=what hangs|helper that ignores TERM|without a project line"


def one(job: tuple[str, str, str]) -> str:
    name, test, choose = job
    with tempfile.TemporaryDirectory(dir=HERE, prefix="stress-") as text:
        folder = Path(text)
        for part, content in [("infra/server/look.sh", SCRIPT), ("scripts/look.test.ts", test), ("package.json", '{"type":"module"}\n')]:
            (folder / part).parent.mkdir(parents=True, exist_ok=True)
            (folder / part).write_text(content)
        began = time.monotonic()
        ran = subprocess.run(["node", "--test", "--test-reporter=tap", choose, str(folder / "scripts/look.test.ts")],
                             cwd=folder, text=True, capture_output=True, env={"PATH": os.environ["PATH"], "HOME": text, "TMPDIR": text})
        why = [line.strip()[:330] for line in ran.stdout.splitlines() if line.strip().startswith(("not ok", "+  ", "error:"))]
        return f"{'RED  ' if ran.returncode else 'green'} {name} ({time.monotonic() - began:.0f} s)" + "".join(f"\n      {line}" for line in why[:14])


def main(where: str) -> None:
    busy = None
    if where == "core":
        os.sched_setaffinity(0, {15})
        busy = subprocess.Popen([sys.executable, "-c", "while True: pass"])
    each = 5 if where == "free" else 2
    jobs = [("TERM rows, 21 in one copy", MANY, HELPER)] * each + [("quick cases", TEST, QUICK)] * (5 if where == "free" else 3)
    try:
        with concurrent.futures.ThreadPoolExecutor(len(jobs)) as pool:
            for line in pool.map(one, jobs):
                print(f"{where}: {line}", flush=True)
    finally:
        if busy:
            busy.kill()
            busy.wait()


main(sys.argv[1])
