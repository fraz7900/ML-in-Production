"""Made-up folders, stand-ins for the outside commands and a made-up /proc. No real folder is read."""

import importlib.machinery
import importlib.util
import json
import os
import sys
from datetime import UTC, datetime, timedelta
from email.utils import format_datetime
from pathlib import Path

TOOL = Path(__file__).resolve().parents[1]
MAIN_SHA = "a" * 40
CONTAINER = "c" * 64

STAND_IN = """#!{python} -I
import json, os, sys
base = os.path.dirname(os.path.dirname(os.path.abspath(sys.argv[0])))
name = os.path.basename(sys.argv[0])
key = name + " " + sys.argv[1] if name == "docker" else name
with open(base + "/calls.jsonl", "a") as log:
    log.write(json.dumps([key, name, *sys.argv[1:]]) + "\\n")
with open(base + "/calls.jsonl") as log:
    used = sum(json.loads(line)[0] == key for line in log) - 1
with open(base + "/answers.json") as handle:
    queue = json.load(handle)[key]
answer = queue[min(used, len(queue) - 1)]
sys.stdout.write(answer["out"])
sys.stderr.write(answer["err"])
sys.exit(answer["code"])
"""


def load(name):
    """Import one of the programs; they have no .py ending."""
    loader = importlib.machinery.SourceFileLoader(f"offload_program_{name}", str(TOOL / name))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    assert spec
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


def answer(out="", code=0, err=""):
    return {"out": out, "code": code, "err": err}


def google_head(offset=timedelta()):
    date = format_datetime(datetime.now(UTC) + offset, usegmt=True)
    return f"HTTP/2 404 \r\ncontent-type: text/html\r\ndate: {date}\r\n\r\n"


def pull(number, state="MERGED", branch="agent/T-001-x", head="b" * 40):
    return {"number": number, "state": state, "headRefName": branch, "headRefOid": head}


def snapshot(folder):
    """Names, sizes, times and content of everything below a folder."""
    seen = {}
    for path in sorted(folder.rglob("*")):
        stat = path.lstat()
        content = path.read_bytes() if path.is_file() and not path.is_symlink() else None
        seen[str(path)] = (stat.st_mode, stat.st_size, stat.st_mtime_ns, content)
    return seen


class World:
    def __init__(self, base, monkeypatch):
        self.base = base
        self.root, self.repo, self.state = base / "root", base / "repo", base / "state"
        self.proc, self.bin = base / "proc", base / "bin"
        for folder in (self.root, self.repo / "ship", self.proc, self.bin):
            folder.mkdir(parents=True)
        (self.root / "t-001-x").mkdir()
        (self.root / "t-001-x" / "notes.txt").write_text("made up")
        self.events(("accept", "T-001", "2026-12-01T00:00:00+00:00"))
        real = json.loads((TOOL / "paths.json").read_text())
        self.paths = base / "paths.json"
        self.paths.write_text(json.dumps({**real, "root": str(self.root), "repo": str(self.repo)}))
        for name in ("git", "gh", "docker", "curl"):
            (self.bin / name).write_text(STAND_IN.format(python=sys.executable))
            (self.bin / name).chmod(0o755)
        self.answers = {}
        self.answer("git", answer(f"{MAIN_SHA}\trefs/heads/main\n"))
        self.answer("gh", answer(json.dumps([pull(1)])))
        self.answer("docker ps", answer(""))
        self.answer("docker inspect", answer(""))
        self.answer("curl", answer(google_head()))
        monkeypatch.setenv("PATH", str(self.bin))

    def answer(self, key, *answers):
        self.answers = {**self.answers, key: list(answers)}
        (self.base / "answers.json").write_text(json.dumps(self.answers))

    def events(self, *rows):
        lines = [json.dumps({"ts": ts, "event": event, "task": task}) + "\n" for event, task, ts in rows]
        (self.repo / "ship" / "events.jsonl").write_text("".join(lines))

    def process(self, pid, cwd="/", files=(), mapped=()):
        folder = self.proc / str(pid)
        (folder / "fd").mkdir(parents=True)
        os.symlink(cwd, folder / "cwd")
        for number, target in enumerate(files):
            os.symlink(target, folder / "fd" / str(number))
        lines = [b"7f00-7f01 r--p 00000000 08:20 12    " + os.fsencode(path) + b"\n" for path in mapped]
        (folder / "maps").write_bytes(b"".join(lines) + b"7f02-7f03 rw-p 00000000 00:00 0\n")
        return folder

    def calls(self):
        log = self.base / "calls.jsonl"
        return [json.loads(line)[1:] for line in log.read_text().splitlines()] if log.exists() else []

    def args(self):
        return ["--paths", str(self.paths), "--state", str(self.state)]

    def runs(self):
        folder = self.state / "facts"
        return sorted(folder.iterdir()) if folder.exists() else []

    def facts(self, name):
        (run,) = self.runs()
        return json.loads((run / name).read_text())
