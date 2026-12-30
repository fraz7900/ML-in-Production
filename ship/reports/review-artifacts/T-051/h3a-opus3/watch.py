"""One stock run as a person starts it (npm run try:server-set), while Docker's own health word of the three containers is
read every 0.3 s. Prints the run's output and each change of health, with seconds since the start."""
import json
import pathlib
import re
import subprocess
import threading
import time

APP = pathlib.Path(__file__).resolve().parent.parent.parent / "projects/yaarian"
start = time.time()
child = subprocess.Popen(["npm", "run", "try:server-set", "--", "yaarian-backend:t051-h3a"], cwd=APP, text=True,
                         stdout=subprocess.PIPE, stderr=subprocess.PIPE)
rows: list[str] = []
project = ""


def read() -> None:
    global project
    for line in child.stdout:
        rows.append(f"{time.time() - start:6.1f} {line.rstrip()}")
        found = re.search(r"yaarian-set-try-[0-9a-f]{8}", line)
        project = project or (found.group(0) if found else "")


reader = threading.Thread(target=read)
reader.start()
last: dict[str, str] = {}
while child.poll() is None:
    time.sleep(0.3)
    if not project:
        continue
    ids = subprocess.run(["docker", "ps", "-a", "-q", "--filter", f"label=com.docker.compose.project={project}"], capture_output=True, text=True).stdout.split()
    for one in ids:
        got = subprocess.run(["docker", "inspect", one], capture_output=True, text=True)
        if got.returncode != 0:
            continue
        info = json.loads(got.stdout)[0]
        health = info["State"].get("Health") or {}
        name = info["Name"].split("-")[-2]
        word = f"{info['State']['Status']}/{health.get('Status')}/failing {health.get('FailingStreak')}"
        if last.get(name) != word:
            last[name] = word
            rows.append(f"{time.time() - start:6.1f}      [docker] {name} {word}")
reader.join()
print("\n".join(rows))
print("stderr:", child.stderr.read())
print("exit", child.returncode)
