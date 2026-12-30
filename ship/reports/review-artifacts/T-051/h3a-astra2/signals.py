"""Ends the try-out in several ways and says what is left. One tree per case, all cases side by side."""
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
BIN = APP / "node_modules/.bin"
IMAGE = "yaarian-backend:t051-h3a"
# case -> (words after which to act, seconds to wait then, what to send, PATH without this program)
CASES = {
    "c-project": ("project yaarian", 0.0, "ctrl-c", None),
    "c-refusal": ("all images are", 0.4, "ctrl-c", None),
    "c-main-up": ("refuses to start without an image tag", 0.6, "ctrl-c", None),
    "c-redis": ("Redis keeps nothing", 0.7, "ctrl-c-twice", None),
    "hup": ("/readyz:", 0.2, "close", None),
    "term-npm": ("/readyz:", 0.2, "term-npm", None),
    "kill9": ("/readyz:", 0.5, "kill9", None),
    "c-tee": ("/readyz:", 0.2, "ctrl-c", None),
    "hup-err": ("/readyz:", 0.2, "close", None),
    "hup-err-fixed": ("/readyz:", 0.2, "close", None),
    "no-script-fixed": (None, 0.0, None, "script"),
    "no-script": (None, 0.0, None, "script"),
    "no-docker": (None, 0.0, None, "docker"),
}


def tree_for(name: str) -> pathlib.Path:
    tree = HERE / "sig" / name / "projects/yaarian"
    shutil.copytree(APP / "infra/server", tree / "infra/server", dirs_exist_ok=True)
    (tree / "scripts").mkdir(exist_ok=True)
    shutil.copy(APP / "scripts/try-server-set.ts", tree / "scripts/try-server-set.ts")
    if "-fixed" in name:  # the proposed fix of F-T-051-831
        file = tree / "scripts/try-server-set.ts"
        text = file.read_text()
        for old, new in (
            ("let failed = 0;\n", "let failed = 0;\nfor (const out of [process.stdout, process.stderr]) out.on(\"error\", () => undefined);\n"),
            ("    running.add(child);\n", "    running.add(child);\n    child.on(\"error\", (error) => { running.delete(child); resolve({ code: -1, out: error.message }); });\n"),
        ):
            assert old in text
            text = text.replace(old, new)
        file.write_text(text)
    (tree / "package.json").write_text(json.dumps({"type": "module", "scripts": {
        "try:server-set": f"{BIN}/tsc --version && {BIN}/tsx scripts/try-server-set.ts"}}))
    return tree


def path_without(program: str | None, tree: pathlib.Path) -> str:
    if program is None:
        return os.environ["PATH"]
    only = tree / "bin"
    only.mkdir(exist_ok=True)
    for tool in ("node", "npm", "sh", "docker", "script", "env"):
        found = shutil.which(tool)
        if tool != program and found and not (only / tool).exists():
            (only / tool).symlink_to(os.path.realpath(found) if tool != "npm" else found)
    return str(only)


def left(project: str) -> str:
    label = f"label=com.docker.compose.project={project}"
    names = subprocess.run(["docker", "ps", "-a", "--filter", label, "--format", "{{.Names}}={{.State}}"], capture_output=True, text=True).stdout.split()
    nets = subprocess.run(["docker", "network", "ls", "--filter", label, "--format", "net:{{.Name}}"], capture_output=True, text=True).stdout.split()
    return " ".join(names + nets) or "nothing"


def run(name: str, results: dict[str, str]) -> None:
    after, wait, act, missing = CASES[name.split("@")[0]]
    tree = tree_for(name)
    env = {**os.environ, "PATH": path_without(missing, tree)}
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(tree)
        shell = {"c-tee": f"npm run try:server-set -- {IMAGE} | tee out.txt",
                 "hup-err": f"npm run try:server-set -- {IMAGE} 2> err.txt",
                 "hup-err-fixed": f"npm run try:server-set -- {IMAGE} 2> err.txt"}.get(name.split("@")[0])
        if shell:
            os.execvpe("sh", ["sh", "-c", shell], env)
        os.execvpe("npm", ["npm", "run", "try:server-set", "--", IMAGE], env)
    out, acted, ended_at, start = "", None, None, time.time()
    while time.time() - start < 110:
        ready, _, _ = select.select([fd], [], [], 0.05) if fd >= 0 else ([], [], [])
        if ready:
            try:
                out += os.read(fd, 65536).decode(errors="replace")
            except OSError:
                pass
        if after and acted is None and after in out:
            time.sleep(wait)
            acted = time.time()
            if act.startswith("ctrl-c"):
                os.write(fd, b"\x03")
                if act.endswith("twice"):
                    time.sleep(0.5)
                    os.write(fd, b"\x03")
            elif act == "close":
                os.close(fd)
                fd = -1
            elif act == "term-npm":
                os.kill(pid, signal.SIGTERM)
            elif act == "kill9":
                found = subprocess.run(["pgrep", "-f", f"{BIN.parent}.*scripts/try-server-set.ts"], capture_output=True, text=True).stdout.split()
                for one in found:
                    if os.path.realpath(f"/proc/{one}/cwd") == str(tree):
                        os.kill(int(one), signal.SIGKILL)
        if ended_at is None and os.waitpid(pid, os.WNOHANG)[0] == pid:
            ended_at = time.time()
            break
    match = re.search(r"project (yaarian-set-try-\w+)", out)
    project = match.group(1) if match else "none"
    at_exit = left(project)
    until = time.time() + 30
    while left(project) != "nothing" and time.time() < until:
        time.sleep(1)
    scratch = [str(p.relative_to(tree.parent.parent)) for p in (tree.parent.parent / "data").glob("server-set-try-*/*")] if (tree.parent.parent / "data").exists() else []
    seconds = f"{ended_at - (acted or start):.1f} s" if ended_at else "never"
    tail = " / ".join(x for x in out.replace("\r", "").strip().split("\n")[-7:] if x.strip())
    if (tree / "err.txt").exists():
        tail += " / STDERR: " + (tree / "err.txt").read_text()[:700]
    results[name] = (f"== {name}: {project}, npm ended after {seconds}\n   left when npm ended: {at_exit}\n   left 30 s later: {left(project)}"
                     f"\n   scratch: {scratch or 'nothing'}\n   last words: {tail[-900:]}")


results: dict[str, str] = {}
threads = [threading.Thread(target=run, args=(name, results)) for name in sys.argv[1:]]
for thread in threads:
    thread.start()
for thread in threads:
    thread.join()
print("\n".join(results.get(name, f"== {name}: no result") for name in sys.argv[1:]))

# As a test: exit 1 if a case left something. What it left is this script's own and is stopped here (no volume is removed).
bad = [name for name in sys.argv[1:] if "left 30 s later: nothing" not in results.get(name, "")]
for name in bad:
    found = re.search(r"yaarian-set-try-\w+", results.get(name, ""))
    if found:
        subprocess.run(["docker", "compose", "-p", found.group(0), "down"], capture_output=True)
print("LEFT SOMETHING BEHIND:", " ".join(bad) or "none")
sys.exit(1 if bad else 0)
