"""Round 3 (Opus): look.test.ts whole, in three parts side by side, with typecheck and lint.

  flock -w 7000 /tmp/yaarian-tests-a.lock python3 -I data/h9b-review3/checks.py
"""
import subprocess
import time
from pathlib import Path

Y = Path(__file__).resolve().parents[2] / "projects/yaarian"
DEAF, HANGS = "helper that ignores TERM", "what hangs"
TEST = ["npx", "--no-install", "tsx", "--test", "--test-reporter=spec"]
FILE = "scripts/look.test.ts"
JOBS = {
    "look.test.ts, deaf helper": [*TEST, f"--test-name-pattern={DEAF}", FILE],
    "look.test.ts, what hangs": [*TEST, f"--test-name-pattern={HANGS}", FILE],
    "look.test.ts, the rest": [*TEST, f"--test-skip-pattern={DEAF}|{HANGS}", FILE],
    "typecheck": ["npm", "run", "typecheck"],
    "tsc on look.test.ts": ["npx", "--no-install", "tsc", "--noEmit", "--strict", "--target", "es2024", "--module", "nodenext",
                            "--moduleResolution", "nodenext", "--types", "node", "--skipLibCheck", "--ignoreConfig", FILE],
    "lint of the changed file": ["npx", "--no-install", "eslint", FILE],
    "lint, whole": ["npx", "--no-install", "eslint", ".", "--ignore-pattern", "apps/mobile/data/**"],
}
began = time.monotonic()
running = {name: subprocess.Popen(args, cwd=Y, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT) for name, args in JOBS.items()}
for name, child in running.items():
    out = child.communicate()[0]
    print(f"== {name}: exit {child.returncode}, by {time.monotonic() - began:.0f} s")
    keep = [line for line in out.splitlines() if line.lstrip().startswith(("✔", "✖", "ℹ tests", "ℹ fail", "/")) or " error " in line]
    print("\n".join(line[:200] for line in (keep if "look" in name or child.returncode else [])), flush=True)
