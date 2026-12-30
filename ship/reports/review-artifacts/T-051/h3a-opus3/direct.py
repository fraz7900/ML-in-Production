"""The script itself, without npm and tsx in between: its own exit code after a stop, with stdout and stderr as two pipes.
stderr is read only after the script has ended, so a warning cut off by process.exit would show. Three side by side."""
import os
import pathlib
import re
import shutil
import signal
import subprocess
import threading
import time

HERE = pathlib.Path(__file__).resolve().parent
APP = HERE.parent.parent / "projects/yaarian"
AWAY = 'case "$*" in *"--timeout 60"*|"ps -a -q "*|"network ls -q "*|"volume ls -q "*) exit 1;; esac\n'
CASES = {
    "first-moment": ("project ", 0.02, signal.SIGINT, ""),
    "checks": ("ok   /readyz:", 0.3, signal.SIGHUP, ""),
    "checks-away": ("ok   /readyz:", 0.3, signal.SIGTERM, AWAY),
}
out: dict[str, str] = {}


def run(name: str) -> None:
    word, wait, sent, docker = CASES[name]
    tree = HERE / "direct" / name / "projects/yaarian"
    shutil.copytree(APP / "infra/server", tree / "infra/server", dirs_exist_ok=True)
    (tree / "scripts").mkdir(exist_ok=True)
    (tree / "bin").mkdir(exist_ok=True)
    shutil.copy(APP / "scripts/try-server-set.ts", tree / "scripts/try-server-set.ts")
    (tree / "package.json").write_text('{"type":"module"}\n')
    (tree / "bin/docker").write_text(f'#!/bin/sh\n{docker}exec /usr/bin/docker "$@"\n')
    (tree / "bin/docker").chmod(0o755)
    child = subprocess.Popen(["node", "scripts/try-server-set.ts", "yaarian-backend:t051-h3a"], cwd=tree, text=True,
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE, env={**os.environ, "PATH": f"{tree}/bin:{os.environ['PATH']}"})
    said, stopped = "", 0.0
    for line in child.stdout:
        said += line
        if not stopped and line.startswith(word):
            time.sleep(wait)
            child.send_signal(sent)
            stopped = time.time()
    code = child.wait()
    took = time.time() - stopped
    warning = child.stderr.read()
    project = re.search(r"yaarian-set-try-[0-9a-f]{8}", said).group(0)
    files = [str(one.name) for one in (tree.parent.parent / "data").glob("*/*")]
    label = f"label=com.docker.compose.project={project}"
    left = [subprocess.run(["docker", *what, "-q", "--filter", label], capture_output=True, text=True).stdout.split()
            for what in (["ps", "-a"], ["network", "ls"])]
    if any(left):
        subprocess.run(["docker", "compose", "-p", project, "down", "--remove-orphans"], cwd=tree, capture_output=True)
    out[name] = f"== {name}: exit {code} after {took:.1f} s; left {left}; files {files}\n   last: {said.splitlines()[-1]}\n   stderr: {warning!r}"


threads = [threading.Thread(target=run, args=(name,)) for name in CASES]
for thread in threads:
    thread.start()
for thread in threads:
    thread.join()
print("\n".join(out.get(name, f"== {name}: no result") for name in CASES))
