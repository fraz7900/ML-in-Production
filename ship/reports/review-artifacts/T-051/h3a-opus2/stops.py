"""Round 2: stops, broken outputs and an absent Docker. Usage: stops.py <case>... (side by side). Exit 1 if a case left
something of the try-out without a word. What a case leaves is this script's own; it is taken down at the end (no volumes)."""
import json
import os
import pathlib
import pty
import re
import select
import shutil
import signal
import subprocess
import sys
import threading
import time

HERE = pathlib.Path(__file__).resolve().parent
APP = HERE.parent.parent / "projects/yaarian"
TSX = APP / "node_modules/.bin/tsx"
IMAGE = "yaarian-backend:t051-h3a"
SCRIPT = "scripts/try-server-set.ts"
AWAY = 'case "$*" in *"--timeout 60"*|"ps -a -q "*|"network ls -q "*|"volume ls -q "*) echo "Cannot connect to the Docker daemon" >&2; exit 1;; esac\n'
HANG = 'case "$*" in *"--timeout 60"*) sleep 45;; esac\n'
SLOW = 'case "$*" in "compose version") sleep 2;; esac\n'
TRAP0 = 'case "$*" in "compose version") trap "exit 0" TERM; sleep 2 & wait;; esac\n'
RUN = f"{TSX} {SCRIPT} {IMAGE}"
# case -> words to wait for, seconds then, action, extra lines of the docker in PATH, shell line, change of the script
CASES: dict[str, dict] = {
    "tools": dict(after="project ", wait=0.6, act="ctrl-c", docker=SLOW),
    "tools-trap0": dict(after="project ", wait=0.6, act="ctrl-c", docker=TRAP0),
    "refusal2": dict(after="refuses the example", wait=0.3, act="ctrl-c"),
    "up-early": dict(after="refuses to start without", wait=0.15, act="ctrl-c"),
    "staff": dict(after="/readyz follows Redis", wait=0.4, act="ctrl-c"),
    "redis-hup": dict(after="Redis keeps nothing", wait=0.3, act="close"),
    "cleanup-term": dict(after="ok   stopping the server", wait=0.6, act="term-twice"),
    "cleanup-late": dict(after="ok   stopping the server", wait=1.6, act="ctrl-c"),
    "quit": dict(after="/readyz:", wait=0.3, act="ctrl-backslash"),
    "kill9": dict(after="/readyz:", wait=0.3, act="kill9"),
    "full": dict(shell=f"{RUN} > /dev/full 2>&1; echo $? > code.txt"),
    "closed": dict(shell=f"{RUN} >&- 2>&-; echo $? > code.txt"),
    "head": dict(shell=f"({RUN}; echo $? > code.txt) | head -n 3"),
    "away-end": dict(docker=AWAY),
    "away-stop": dict(after="/readyz:", wait=0.2, act="ctrl-c", docker=AWAY),
    "hang": dict(after="refuses to start without", wait=0.1, act="ctrl-c", docker=HANG, swap=("180_000", "5_000")),
    "no-daemon": dict(env={"DOCKER_HOST": "unix:///nonexistent/docker.sock"}),
}


def project_of(tree: pathlib.Path, out: str) -> str:
    calls = (tree / "calls.txt").read_text() if (tree / "calls.txt").exists() else ""
    found = re.search(r"yaarian-set-try-[0-9a-f]{8}", out + calls)
    return found.group(0) if found else "none"


def left(project: str) -> str:
    label = f"label=com.docker.compose.project={project}"
    names = subprocess.run(["docker", "ps", "-a", "--filter", label, "--format", "{{.Names}}={{.State}}"], capture_output=True, text=True).stdout.split()
    nets = subprocess.run(["docker", "network", "ls", "--filter", label, "--format", "net:{{.Name}}"], capture_output=True, text=True).stdout.split()
    return " ".join(names + nets) or "nothing"


def pids(tree: pathlib.Path) -> list[int]:
    found = subprocess.run(["pgrep", "-f", SCRIPT], capture_output=True, text=True).stdout.split()
    mine = []
    for one in found:
        try:
            if os.path.realpath(f"/proc/{one}/cwd") == str(tree) and "node" in os.path.realpath(f"/proc/{one}/exe"):
                mine.append(int(one))
        except OSError:
            pass
    return mine


def run(name: str, results: dict[str, tuple[str, bool]]) -> None:
    case = CASES[name.split("@")[0]]
    if "@" in name:  # another moment for the same case
        case = {**case, "wait": float(name.split("@")[1])}
    tree = HERE / "stops" / name / "projects/yaarian"
    shutil.copytree(APP / "infra/server", tree / "infra/server", dirs_exist_ok=True)
    (tree / "scripts").mkdir(exist_ok=True)
    (tree / "bin").mkdir(exist_ok=True)
    text = (APP / SCRIPT).read_text()
    if "swap" in case:
        assert text.count(case["swap"][0]) == 1
        text = text.replace(*case["swap"])
    (tree / SCRIPT).write_text(text)
    (tree / "package.json").write_text(json.dumps({"type": "module", "scripts": {"try:server-set": f"tsx {SCRIPT}"}}))
    wrapper = tree / "bin/docker"
    wrapper.write_text(f'#!/bin/sh\necho "$*" >> {tree}/calls.txt\n{case.get("docker", "")}exec /usr/bin/docker "$@"\n')
    wrapper.chmod(0o755)
    env = {**os.environ, "PATH": f"{tree}/bin:{TSX.parent}:{os.environ['PATH']}", **case.get("env", {})}
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(tree)
        if "shell" in case:
            os.execvpe("bash", ["bash", "-c", case["shell"]], env)
        os.execvpe("npm", ["npm", "run", "try:server-set", "--", IMAGE], env)
    out, acted, ended, status, start = "", None, None, 0, time.time()
    while time.time() - start < 130:
        if fd >= 0 and select.select([fd], [], [], 0.05)[0]:
            try:
                out += os.read(fd, 65536).decode(errors="replace")
            except OSError:
                time.sleep(0.05)
        elif fd < 0:
            time.sleep(0.05)
        if case.get("after") and acted is None and case["after"] in out:
            time.sleep(case["wait"])
            acted, act = time.time(), case["act"]
            if act == "ctrl-c":
                os.write(fd, b"\x03")
            elif act == "ctrl-backslash":
                os.write(fd, b"\x1c")
            elif act == "close":
                os.close(fd)
                fd = -1
            elif act in ("term-twice", "kill9"):
                for turn in range(2 if act == "term-twice" else 1):
                    for one in pids(tree):
                        os.kill(one, signal.SIGTERM if act == "term-twice" else signal.SIGKILL)
                    time.sleep(0.3)
        done, status = os.waitpid(pid, os.WNOHANG)
        if done == pid:
            ended = time.time()
            break
    if fd >= 0:
        while select.select([fd], [], [], 0.2)[0]:
            try:
                more = os.read(fd, 65536)
            except OSError:
                break
            out += more.decode(errors="replace")
    project = project_of(tree, out)
    until = time.time() + 15
    remains = left(project)
    # A stop may outlive npm: wait while the script itself still runs.
    while (pids(tree) or remains != "nothing") and time.time() < until:
        time.sleep(0.5)
        remains = left(project)
    files = [str(p) for p in (tree.parent.parent / "data").glob("server-set-try-*/*")]
    alive = pids(tree)
    code = (tree / "code.txt").read_text().strip() if (tree / "code.txt").exists() else (os.waitstatus_to_exitcode(status) if ended else "running")
    seconds = f"{ended - (acted or start):.1f} s" if ended else "NOT ENDED"
    tail = [one[:330] for one in out.replace("\r", "").strip().split("\n") if one.strip()][-3:]
    word = "something may be left" in out or name.startswith(("kill9", "quit"))
    bad = bool((remains != "nothing" or files or alive) and not word)
    extra = ""
    printed = re.search(r"after a kill -9: (docker compose -p \S+ down --remove-orphans)", out)
    if remains != "nothing" and printed:
        # The command as it is printed, from the folder the try-out is run in.
        subprocess.run(["bash", "-c", printed.group(1)], cwd=tree, capture_output=True, text=True)
        extra = f"\n   after the printed command: {left(project)}"
    elif remains != "nothing":
        subprocess.run(["docker", "compose", "-p", project, "down", "--remove-orphans"], capture_output=True)
        extra = f"\n   taken down by this harness: {left(project)}"
    results[name] = (f"== {name}: exit {code}, ended after {seconds}, script still alive {alive}\n   left: {remains}\n   settings files: {files or 'none'}{extra}\n   "
                     + "\n   ".join(tail), bad)


results: dict[str, tuple[str, bool]] = {}
threads = [threading.Thread(target=run, args=(name, results)) for name in sys.argv[1:]]
for thread in threads:
    thread.start()
for thread in threads:
    thread.join()
for name in sys.argv[1:]:
    print(results.get(name, (f"== {name}: NO RESULT", True))[0])
bad = [name for name in sys.argv[1:] if results.get(name, ("", True))[1]]
print("LEFT WITHOUT A WORD:", " ".join(bad) or "none")
sys.exit(1 if bad else 0)
