"""Scratch: preserves the one report of a simulated restored database with the staff command, in a terminal of its own.
No server is started. It answers each question as it appears."""
import os
import pty
import re
import select
import sys
import time

schema = sys.argv[1]
env = {
    "PATH": os.environ["PATH"], "DEPLOY_ENV": "development", "STAFF_NAME": "s1", "COLUMNS": "100",
    "DATABASE_URL": "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian_t052s6bn_test"
                    f"?options=-c%20search_path%3D{schema}",
}
pid, fd = pty.fork()
if pid == 0:
    os.execvpe("node", ["node", "--import", "tsx", "src/staff/main.ts"], env)

seen = ""


def wait_for(pattern: str, seconds: float = 30.0) -> "re.Match[str]":
    """Reads until the pattern stands in what came since the last answer."""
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
    raise SystemExit(f"not seen: {pattern}")


def answer(text: str) -> None:
    global seen
    print(re.sub(r"\x1b\[[0-9;]*[A-Za-z]", "", seen).strip())
    print(f">>> {text}")
    seen = ""
    time.sleep(0.5)
    os.write(fd, f"{text}\r".encode())


wait_for(r"q leave.*> ")
answer("1")
wait_for(r"b back: ")
answer("1")
letter = wait_for(r"(\w) preserve, .*b back: ").group(1)
answer(letter)
word = wait_for(r"Type (\w+) to do it").group(1)
answer(word)
wait_for(r"b back: ")
answer("b")
wait_for(r"b back: |\n> ")
os.kill(pid, 15)
