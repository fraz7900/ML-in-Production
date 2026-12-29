"""Preserves the first listed report through the real staff command in a terminal, with no server running."""
import os
import pty
import re
import select
import sys
import time

env = {"PATH": os.environ["PATH"], "DEPLOY_ENV": "development", "STAFF_NAME": "s1", "COLUMNS": "100",
       "DATABASE_URL": sys.argv[1]}
pid, fd = pty.fork()
if pid == 0:
    os.execvpe("node", ["node", "--import", "tsx", "src/staff/main.ts"], env)
seen = ""


def wait_for(pattern, seconds=20.0):
    global seen
    end = time.time() + seconds
    while time.time() < end:
        found = re.search(pattern, seen, re.S)
        if found:
            return found
        if select.select([fd], [], [], 0.2)[0]:
            try:
                seen += os.read(fd, 4096).decode(errors="replace")
            except OSError:
                break
    print(seen)
    raise SystemExit("not seen: " + pattern)


def answer(text):
    global seen
    print(re.sub(r"\x1b\[[0-9;?]*[A-Za-z]", "", seen).replace("\r", "").strip())
    print(">>> " + text)
    seen = ""
    time.sleep(0.4)
    os.write(fd, (text + "\r").encode())


wait_for(r"q leave.*> ")
answer("1")
wait_for(r"b back: ")
answer("1")
letter = wait_for(r"(\w) preserve, .*b back: ").group(1)
answer(letter)
answer(wait_for(r"Type (\w+) to do it").group(1))
wait_for(r"b back: ")
answer("b")
time.sleep(0.5)
os.kill(pid, 15)
