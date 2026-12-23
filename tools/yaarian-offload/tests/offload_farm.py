"""A made-up repository with worktrees (real git), and hand-written facts for it."""

import json
import os
import subprocess
from datetime import UTC, datetime, timedelta

from offload_stubs import TOOL, load, pull, snapshot

rules = load("rules.py")
ORIGIN = json.loads((TOOL / "paths.json").read_text())["origin"]
GIT_ENV = {
    "GIT_AUTHOR_NAME": "made up",
    "GIT_AUTHOR_EMAIL": "made@up.invalid",
    "GIT_COMMITTER_NAME": "made up",
    "GIT_COMMITTER_EMAIL": "made@up.invalid",
    "GIT_CONFIG_GLOBAL": "/dev/null",
    "GIT_CONFIG_NOSYSTEM": "1",
}


def git(folder, *args):
    done = subprocess.run(
        ["git", "-C", str(folder), *args], capture_output=True, check=True, env={**os.environ, **GIT_ENV}
    )
    return done.stdout.decode().strip()


def moment(value):
    return value.strftime("%Y-%m-%dT%H:%M:%SZ")


class Farm:
    def __init__(self, base):
        self.base = base
        self.root, self.repo, self.state = base / "root", base / "repo", base / "state"
        for folder in (self.root, self.repo, self.state / "class"):
            folder.mkdir(parents=True)
        git(self.repo, "init", "-q", "-b", "main")
        (self.repo / ".gitignore").write_text("*.log\ndist/\ndata/\nnode_modules/\n.venv/\n")
        (self.repo / "code.txt").write_text("made up\n")
        git(self.repo, "add", ".")
        git(self.repo, "commit", "-q", "-m", "base")
        git(self.repo, "remote", "add", "origin", ORIGIN)
        real = json.loads((TOOL / "paths.json").read_text())
        self.paths = base / "paths.json"
        self.paths.write_text(json.dumps({**real, "root": str(self.root), "repo": str(self.repo)}))
        self.heads = {"main": git(self.repo, "rev-parse", "HEAD")}
        self.prs = []
        self.runs = 0

    def commit(self, folder, name="work.txt"):
        (folder / name).write_text("made up " + name)
        git(folder, "add", name)
        git(folder, "commit", "-q", "-m", name)
        return git(folder, "rev-parse", "HEAD")

    def worktree(self, name="t-001-x", branch="agent/T-001-x", state="MERGED"):
        """A finished worktree: one commit, pushed, with its own pull request in the given state."""
        folder = self.root / name
        git(self.repo, "worktree", "add", "-q", "-b", branch, str(folder), "main")
        head = self.commit(folder, f"{name}.txt")
        self.heads[branch] = head
        if state:
            self.prs.append(pull(len(self.prs) + 1, state, branch, head))
        return folder

    def facts(
        self, later=timedelta(days=3), age=timedelta(), tasks=None, containers=(), in_use=(), meta=None
    ):
        """Write a facts folder. `later` puts the Google date after now, so that made-up work is not fresh."""
        self.runs += 1
        run = f"20261224t10{self.runs:04d}z"
        folder = self.state / "facts" / run
        folder.mkdir(parents=True)
        _, paths_sha256 = rules.common.load_paths(str(self.paths))
        header = {
            "format": 1,
            "run": run,
            "tool_sha256": rules.common.tool_sha256(),
            "paths_sha256": paths_sha256,
        }
        now = datetime.now(UTC)
        written = {
            "prs.json": self.prs,
            "containers.json": [{"id": "c" * 64, "paths": list(containers)}],
            "in_use.json": {**header, "unreadable": 4, "own_unreadable": [], "paths": list(in_use)},
            "tasks.json": tasks or {},
            "clock.json": {**header, "google_date": moment(now + later), "local_date": moment(now)},
            "meta.json": {
                **header,
                "complete": True,
                "why_partial": [],
                "ended": moment(now - age),
                **(meta or {}),
            },
        }
        heads = "".join(f"{sha}\trefs/heads/{branch}\n" for branch, sha in self.heads.items())
        (folder / "heads.txt").write_text(heads)
        for name, value in written.items():
            (folder / name).write_text(json.dumps(value))
        return run

    def args(self, run):
        return ["--paths", str(self.paths), "--state", str(self.state), "--run", run]

    def judge(self, run=None, options=None, **facts):
        """Run the rules; the made-up folders, the repository included, must stay as they were."""
        run = run or self.facts(**facts)
        before = snapshot(self.root), snapshot(self.repo)
        code = rules.main(self.args(run), **(options or {}))
        assert (snapshot(self.root), snapshot(self.repo)) == before
        written = json.loads((self.state / "class" / f"{run}.json").read_text())
        return code, {item["name"]: item for item in written["items"]}, written

    def reasons(self, name="t-001-x", **facts):
        return self.judge(**facts)[1][name]["reasons"]
