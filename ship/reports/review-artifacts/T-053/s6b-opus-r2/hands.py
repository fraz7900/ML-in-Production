"""Print hands.mts in an 80-column tmux pane and show which screen lines lack the mark."""
import pathlib
import subprocess
import time

ROOT = pathlib.Path(__file__).resolve().parents[2]
TMUX = ["tmux", "-L", "t053-s6b-opus-r2-h", "-f", "/dev/null", "-u"]
TSX = "projects/yaarian/node_modules/.bin/tsx data/t053-s6b-opus-r2/hands.mts"


def run(*args: str) -> str:
    return subprocess.run([*TMUX, *args], cwd=ROOT, capture_output=True, text=True, timeout=10).stdout


for code in ("261d", "26f9", "270c", "270d", "270a", "2764"):
    run("new-session", "-d", "-s", code, "-x", "80", "-y", "12", f"{TSX} {code}; sleep 20")
    screen = ""
    for _ in range(40):
        screen = run("capture-pane", "-p", "-t", code)
        if "all marked" in screen:
            break
        time.sleep(0.25)
    print("== U+" + code.upper())
    for line in screen.splitlines():
        if line.strip():
            print("  marked  " if line.startswith("\u2502 ") else "  UNMARKED", ascii(line)[-60:])
    run("kill-session", "-t", code)
run("kill-server")
