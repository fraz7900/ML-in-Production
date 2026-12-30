"""Round 4 (Opus): look.test.ts whole, in three parts side by side; typecheck and lint one after the other beside it (memory).

  flock -w 7000 /tmp/yaarian-tests-a.lock python3 -I data/h9b-review4/checks.py
"""
import concurrent.futures
import subprocess
import time
from pathlib import Path

Y = Path(__file__).resolve().parents[2] / "projects/yaarian"
DEAF, HANGS = "helper that ignores TERM", "what hangs"
TEST = ["npx", "--no-install", "tsx", "--test", "--test-reporter=spec"]
FILE = "scripts/look.test.ts"
GROUPS = [
    [("look.test.ts, deaf helper", [*TEST, f"--test-name-pattern={DEAF}", FILE])],
    [("look.test.ts, what hangs", [*TEST, f"--test-name-pattern={HANGS}", FILE])],
    [("look.test.ts, the rest", [*TEST, f"--test-skip-pattern={DEAF}|{HANGS}", FILE])],
    [("typecheck", ["npm", "run", "typecheck"]), ("lint of the changed file", ["npx", "--no-install", "eslint", FILE]),
     ("lint, whole", ["npx", "--no-install", "eslint", "."])],
]


def run(group):
    text = []
    for name, args in group:
        began = time.monotonic()
        ran = subprocess.run(args, cwd=Y, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        keep = [line for line in ran.stdout.splitlines() if line.lstrip().startswith(("✔", "✖", "ℹ tests", "ℹ fail", "/")) or " error " in line]
        text.append(f"== {name}: exit {ran.returncode} in {time.monotonic() - began:.0f} s")
        text += [line[:200] for line in (keep if "look" in name or ran.returncode else [])]
    return "\n".join(text)


with concurrent.futures.ThreadPoolExecutor(4) as pool:
    for output in pool.map(run, GROUPS):
        print(output, flush=True)
