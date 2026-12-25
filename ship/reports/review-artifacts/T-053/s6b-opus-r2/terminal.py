"""Round 1 reproduction again in an 80-column tmux pane, then measure.mts in the same terminal."""
import pathlib
import subprocess
import time

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[1]
TMUX = ["tmux", "-L", "t053-s6b-opus-r2", "-f", "/dev/null", "-u"]
TSX = "projects/yaarian/node_modules/.bin/tsx data/t053-s6b-opus-r2/"


def run(*args: str) -> str:
    return subprocess.run([*TMUX, *args], cwd=ROOT, capture_output=True, text=True, timeout=10).stdout


for kind in ("control", "small", "hexagram", "tangut"):
    run("new-session", "-d", "-s", kind, "-x", "80", "-y", "12", f"{TSX}fake-line.mts {kind}; sleep 20")
    screen = ""
    for _ in range(40):
        screen = run("capture-pane", "-p", "-t", kind)
        if "all marked" in screen:
            break
        time.sleep(0.25)
    print("==", kind)
    for line in screen.splitlines():
        if line.strip():
            print("  marked  " if line.startswith("\u2502 ") else "  UNMARKED", ascii(line)[:60])
    run("kill-session", "-t", kind)

result = HERE / "measured.json"
run("new-session", "-d", "-s", "measure", "-x", "80", "-y", "12", f"timeout 200 {TSX}measure.mts 2> data/t053-s6b-opus-r2/measure.err")
for _ in range(400):
    if result.exists() or not run("list-sessions"):
        break
    time.sleep(0.5)
time.sleep(0.5)
print("measured", result.read_text() if result.exists() else "NOTHING")
run("kill-server")
