"""F-T-051-907: a stop while `docker compose up` runs can leave this run's network (or more) behind without a word.
Run from the repository root, under the test lock, with Node 24, the npm dependencies and the three local images:
    flock -w 7000 /tmp/yaarian-tests-a.lock python3 F-T-051-907.py [tries=10] [first ms=0] [step ms=50]
Runs the unchanged try-out `tries` times side by side, presses Ctrl-C (SIGINT) at a different moment of an `up` in each,
lets it end, waits 5 s, and asks Docker what still carries the project's label. Exit 1 if the script ended without the
words "something may be left" and something is there. Takes down, by project name and without volumes, what it found."""
import os
import pathlib
import re
import signal
import subprocess
import sys
import threading
import time

ROOT = pathlib.Path.cwd()
# REVIEW_APP: another copy of projects/yaarian, to try a repair.
APP = ROOT / "projects/yaarian"
TSX = ROOT / "projects/yaarian/node_modules/.bin/tsx"
TRIES, FIRST, STEP = (int(sys.argv[i]) if len(sys.argv) > i else default for i, default in ((1, 10), (2, 0), (3, 50)))
WORDS = ("ok   refuses the example file", "ok   refuses to start without an image tag")
found: list[str] = []
lines: list[str] = []


def left(project: str) -> list[str]:
    label = f"label=com.docker.compose.project={project}"
    asked = (["ps", "-a", "--format", "container {{.Names}} {{.State}}"], ["network", "ls", "--format", "network {{.Name}}"],
             ["volume", "ls", "--format", "volume {{.Name}}"])
    return [one for what in asked for one in subprocess.run(["docker", *what, "--filter", label], capture_output=True, text=True, check=True).stdout.splitlines()]


def run(number: int) -> None:
    word, wait = WORDS[number % 2], (FIRST + STEP * (number // 2)) / 1000
    child = subprocess.Popen([str(TSX), "scripts/try-server-set.ts", "yaarian-backend:t051-h3a"], cwd=APP, text=True,
                             start_new_session=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    out, stopped = "", 0.0
    for line in child.stdout:
        out += line
        if not stopped and line.startswith(word):
            time.sleep(wait)
            os.killpg(child.pid, signal.SIGINT)
            stopped = time.time()
    child.wait()
    took = time.time() - stopped
    project = re.search(r"project (yaarian-set-try-[0-9a-f]{8}),", out).group(1)
    settings = pathlib.Path(re.search(r"settings file in (.+?);", out).group(1))
    lines.append(f"{project}: exit {child.returncode}, settings={settings.exists()}, signal={'stopped by SIGINT' in out}, unexpected lines={[l for l in out.splitlines() if l.startswith(('FAIL', 'all checks ok'))]}")
    at_exit = left(project)
    time.sleep(5)
    later = left(project)
    said = "something may be left" in out
    lines.append(f"{word[5:28]!r} +{wait:.2f} s: ended after {took:.1f} s, {'said something is left' if said else 'said nothing'}; "
                 f"at the end {at_exit or 'nothing'}, 5 s later {later or 'nothing'}")
    if later and not said:
        found.append(project)
    if later:
        subprocess.run(["docker", "compose", "-p", project, "down", "--remove-orphans"], cwd=ROOT / "projects/yaarian/scripts", capture_output=True)


assert TRIES <= 3
threads = [threading.Thread(target=run, args=(number,)) for number in range(TRIES)]
for thread in threads:
    thread.start()
for thread in threads:
    thread.join()
print("\n".join(sorted(lines)))
print(f"{len(found)} of {TRIES} stops left something without a word")
sys.exit(1 if found or len(lines)!=2*TRIES else 0)
