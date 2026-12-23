"""Run shown.test.ts and line-block.test.ts eight times against the 'friend-only-side-a' breakage: is it caught by luck?"""
import pathlib
import subprocess

HERE = pathlib.Path(__file__).resolve().parent
VITEST = HERE.parents[1] / "projects/yaarian/node_modules/.bin/vitest"
for turn in range(8):
    done = subprocess.run([str(VITEST), "run", "--root", str(HERE / "mutants/friend-only-side-a"), "--maxWorkers=2",
                           "src/shown.test.ts", "src/line-block.test.ts"], capture_output=True, text=True, timeout=240)
    red = [line.strip()[:120] for line in done.stdout.splitlines() if line.strip().startswith("×")]
    print(turn, "RED" if done.returncode else "GREEN", red, flush=True)
