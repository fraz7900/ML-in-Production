"""Round 4 (Opus): why was "a helper that ignores TERM ..." red with a fault that does not touch it? The slow cases again in
temporary copies, side by side, with the message of every red case. The copies go away by themselves.

  flock -w 7000 /tmp/yaarian-tests-a.lock python3 -I data/h9b-review4/repeat.py
"""
import concurrent.futures
import os
import subprocess
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
YAARIAN = HERE.parents[1] / "projects/yaarian"
SCRIPT = (YAARIAN / "infra/server/look.sh").read_text()
TEST = (YAARIAN / "scripts/look.test.ts").read_text()
LIMIT = "timeout --foreground -k 1 5 docker logs"
assert SCRIPT.count(LIMIT) == 1
NO_LOG_LIMIT = SCRIPT.replace(LIMIT, "docker logs")
JOBS = [("no fault, helper case", SCRIPT, "helper that ignores TERM")] * 6 + \
       [("no limit on docker logs, helper case", NO_LOG_LIMIT, "helper that ignores TERM")] * 4 + \
       [("no limit on docker logs, both slow cases", NO_LOG_LIMIT, "what hangs|helper that ignores TERM")] * 2


def one(job: tuple[str, str, str]) -> str:
    name, script, pattern = job
    with tempfile.TemporaryDirectory(dir=HERE, prefix="repeat-") as text:
        folder = Path(text)
        for part, content in [("infra/server/look.sh", script), ("scripts/look.test.ts", TEST), ("package.json", '{"type":"module"}\n')]:
            (folder / part).parent.mkdir(parents=True, exist_ok=True)
            (folder / part).write_text(content)
        began = time.monotonic()
        ran = subprocess.run(["node", "--test", "--test-reporter=tap", f"--test-name-pattern={pattern}", str(folder / "scripts/look.test.ts")],
                             cwd=folder, text=True, capture_output=True, env={"PATH": os.environ["PATH"], "HOME": text, "TMPDIR": text})
        why = [line.strip()[:420] for line in ran.stdout.splitlines() if line.strip().startswith(("not ok", "+", "error:", "'{", '"{'))]
        return f"{'RED  ' if ran.returncode else 'green'} {name} ({time.monotonic() - began:.0f} s)" + "".join(f"\n      {line}" for line in why)


with concurrent.futures.ThreadPoolExecutor(len(JOBS)) as pool:
    for line in pool.map(one, JOBS):
        print(line, flush=True)
