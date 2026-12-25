"""Run the six parts of measure.mts side by side, each in its own 80-column tmux pane."""
import pathlib
import subprocess
import time

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[1]
TMUX = ["tmux", "-L", "t053-s6b-opus-r2-m", "-f", "/dev/null", "-u"]
SCRATCH = "data/t053-s6b-opus-r2"
PARTS = range(6)


def run(*args: str) -> str:
    return subprocess.run([*TMUX, *args], cwd=ROOT, capture_output=True, text=True, timeout=10).stdout


for part in PARTS:
    # --foreground: without it the program may not read the terminal's answers.
    command = (f"timeout --foreground 60 projects/yaarian/node_modules/.bin/tsx {SCRATCH}/measure.mts {part}"
               f" 2> {SCRATCH}/measure-{part}.err")
    run("new-session", "-d", "-s", f"m{part}", "-x", "80", "-y", "12", command)
results = [HERE / f"measured-{part}.json" for part in PARTS]
for _ in range(130):
    if all(r.exists() for r in results) or not run("list-sessions"):
        break
    time.sleep(0.5)
time.sleep(0.5)
for result in results:
    print(result.name, result.read_text()[:1500] if result.exists() else "NOTHING")
run("kill-server")
