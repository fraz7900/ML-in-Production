"""Print fake-line.mts in a real 80-column tmux pane and show which screen lines lack the mark."""
import pathlib
import subprocess
import time

ROOT = pathlib.Path(__file__).resolve().parents[2]
TMUX = ["tmux", "-L", "t053-s6b-opus-r1", "-f", "/dev/null", "-u"]
SCRIPT = "data/t053-s6b-opus-r1/fake-line.mts"


def run(*args: str) -> str:
    return subprocess.run([*TMUX, *args], cwd=ROOT, capture_output=True, text=True, timeout=10).stdout


print("tmux", subprocess.run(["tmux", "-V"], capture_output=True, text=True, timeout=5).stdout.strip())
for kind in ("control", "small", "hexagram", "tangut"):
    command = f"projects/yaarian/node_modules/.bin/tsx {SCRIPT} {kind}; sleep 20"
    run("new-session", "-d", "-s", kind, "-x", "80", "-y", "12", command)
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
