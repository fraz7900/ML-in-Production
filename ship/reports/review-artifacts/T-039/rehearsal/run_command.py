"""Runs the phone command as a terminal would (its own process group) and writes down what a person sees, with times.

Usage: python3 -I run_command.py <label> [--phones 1|2] [--sigint-after <text> <seconds>]... -- <command arguments>
--sigint-after: that long after a line with <text> was printed, send SIGINT to the group (repeat for a second press).
The log goes to logs/<label>.log. It also notes changes of the phone test's container and when the processes ended.
"""
import argparse
import os
import signal
import subprocess
import threading
import time
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
YAARIAN = HERE.parents[1] / "projects" / "yaarian"
COMMAND = ["npx", "tsx", "scripts/phone-call-test.ts"]
CONTAINERS = ["docker", "ps", "-a", "--filter", "label=com.docker.compose.project=yaarian-phone-test",
              "--format", "{{.ID}}={{.State}}"]
AFTERWARDS_SECONDS = 15.0


class Log:
    def __init__(self, path: Path) -> None:
        self.began = time.monotonic()
        self.file = open(path, "w", encoding="utf-8")
        self.lock = threading.Lock()

    def write(self, kind: str, text: str) -> None:
        with self.lock:
            self.file.write(f"{time.monotonic() - self.began:7.1f} s {kind} {text}\n")
            self.file.flush()


def container_state() -> str:
    run = subprocess.run(CONTAINERS, capture_output=True, text=True, timeout=30, check=False)
    return " ".join(sorted(run.stdout.split())) or "none"


def watch_containers(log: Log, done: threading.Event) -> None:
    before = None
    while not done.is_set():
        now = container_state()
        if now != before:
            log.write("[docker]", now)
            before = now
        done.wait(0.5)


def group_alive(pgid: int) -> bool:
    try:
        os.killpg(pgid, 0)
        return True
    except ProcessLookupError:
        return False


def press(log: Log, pgid: int, seconds: float) -> None:
    time.sleep(seconds)
    if group_alive(pgid):
        os.killpg(pgid, signal.SIGINT)
        log.write("[key]", "Ctrl-C (SIGINT to the group)")
    else:
        log.write("[key]", "Ctrl-C not sent: the group was already gone")


def press_when_asked(log: Log, pgid: int, asked: Path, done: threading.Event) -> None:
    """Ctrl-C once the file logs/<label>.ctrlc appears, for a run that waits."""
    while not done.is_set() and group_alive(pgid):
        if asked.exists():
            press(log, pgid, 0)
            return
        done.wait(0.1)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("label")
    parser.add_argument("--phones", default="2", choices=["1", "2"])
    parser.add_argument("--sigint-after", nargs=2, action="append", default=[], metavar=("TEXT", "SECONDS"))
    parser.add_argument("rest", nargs="*")
    args = parser.parse_args()

    env = {**os.environ, "PATH": f"{HERE / 'bin'}:{os.environ['PATH']}", "REHEARSAL_PHONES": args.phones}
    (HERE / "logs").mkdir(exist_ok=True)
    log = Log(HERE / "logs" / f"{args.label}.log")
    log.write("[start]", f"{datetime.now():%H:%M:%S} {' '.join(COMMAND + args.rest)} (stand-in phones: {args.phones})")
    done = threading.Event()
    watcher = threading.Thread(target=watch_containers, args=(log, done), daemon=True)
    watcher.start()
    child = subprocess.Popen([*COMMAND, *args.rest], cwd=YAARIAN, env=env, stdin=subprocess.DEVNULL,
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, start_new_session=True)
    log.write("[group]", str(child.pid))
    exit_logged = threading.Thread(target=lambda: log.write("[shell]", f"the command returned {child.wait()} (a prompt would show now)"))
    exit_logged.start()
    asked = HERE / "logs" / f"{args.label}.ctrlc"
    threading.Thread(target=press_when_asked, args=(log, child.pid, asked, done), daemon=True).start()

    waiting = [(text, float(seconds)) for text, seconds in args.sigint_after]
    presses: list[threading.Thread] = []
    for line in child.stdout:
        log.write("|", line.rstrip("\n"))
        for entry in [entry for entry in waiting if entry[0] in line]:
            thread = threading.Thread(target=press, args=(log, child.pid, entry[1]))
            thread.start()
            presses.append(thread)
        waiting = [entry for entry in waiting if entry[0] not in line]
    log.write("[output]", "closed")
    exit_logged.join()
    for thread in presses:
        thread.join()
    while group_alive(child.pid):
        time.sleep(0.2)
    log.write("[group]", "no process of the group is left")
    time.sleep(AFTERWARDS_SECONDS)
    log.write("[docker]", f"{AFTERWARDS_SECONDS:.0f} s later: {container_state()}")
    done.set()
    watcher.join()


if __name__ == "__main__":
    main()
