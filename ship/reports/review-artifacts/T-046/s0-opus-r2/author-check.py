#!/usr/bin/env python3
"""Checks ONE node_modules folder from a quick-relief list. Read-only: it changes and removes nothing.

Usage: quick-relief-check.py LIST FOLDER      exit 0 = every check passed, exit 1 = leave this folder alone
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import sys
import time

ROOT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6"
SHAPE = re.compile(re.escape(ROOT) + r"/[a-z0-9][a-z0-9.-]*/projects/yaarian(/(apps|packages|services)/[a-z0-9-]+)?/node_modules")
CACHE = re.compile(r"^(\.vitest-cache|\.vite)(/|$)")
MAX_LIST_AGE_SECONDS = 24 * 3600
INSTALL_SLACK_SECONDS = 5


class Refused(Exception):
    """This folder must stay."""


def need(ok: bool, reason: str) -> None:
    if not ok:
        raise Refused(reason)


def git(worktree: str, *args: str) -> str:
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")} | {"GIT_OPTIONAL_LOCKS": "0"}
    done = subprocess.run(["git", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-C", worktree, *args],
                          capture_output=True, text=True, env=env, timeout=60, stdin=subprocess.DEVNULL, check=False)
    need(done.returncode == 0, "git failed: " + done.stderr[:100])
    return done.stdout


def load_list(path: str, root: str = ROOT) -> dict[str, dict]:
    with open(path, encoding="utf-8") as handle:
        data = json.load(handle)
    age = time.time() - data["made"]
    need(0 <= age < MAX_LIST_AGE_SECONDS, "the list is older than 24 hours: ask for a new one")
    return {row["folder"]: row for row in data["folders"]}


def packages(path: str) -> dict[str, tuple]:
    with open(path, encoding="utf-8") as handle:
        found = json.load(handle)["packages"]
    return {k: (v.get("version"), v.get("integrity"), bool(v.get("link"))) for k, v in found.items() if "node_modules/" in k}


def check_not_in_use(worktree: str) -> None:
    for pid in filter(str.isdigit, os.listdir("/proc")):
        base = f"/proc/{pid}"
        try:
            places = [os.readlink(base + "/cwd")] + [os.readlink(f"{base}/fd/{n}") for n in os.listdir(base + "/fd")]
            with open(base + "/maps", encoding="utf-8", errors="replace") as handle:
                places += [line.split(None, 5)[-1].strip() for line in handle if "/" in line]
        except OSError:
            continue  # ended, or belongs to another user
        need(not any((p + "/").startswith(worktree + "/") for p in places), f"process {pid} uses this worktree")


def check_untouched(folder: str, installed_at: float) -> None:
    device = os.lstat(folder).st_dev
    stack = [folder]
    while stack:
        with os.scandir(stack.pop()) as entries:
            for entry in entries:
                info = entry.stat(follow_symlinks=False)
                relative = os.path.relpath(entry.path, folder)
                need(info.st_dev == device, "another disk is mounted at " + relative)
                need(entry.name != ".git", "git repository at " + relative)
                if entry.is_dir(follow_symlinks=False):
                    if not CACHE.match(relative):
                        stack.append(entry.path)
                elif not CACHE.match(relative):
                    newest = max(info.st_mtime, info.st_ctime)
                    need(newest <= installed_at + INSTALL_SLACK_SECONDS, "changed after the install: " + relative)


def check(list_path: str, folder: str) -> str:
    row = load_list(list_path).get(folder)
    need(row is not None, "not on the list")
    need(SHAPE.fullmatch(folder) is not None, "unexpected path")
    need(os.path.realpath(folder) == folder and os.path.isdir(folder), "a link, or not a folder")
    need(os.lstat(folder).st_uid == os.getuid(), "belongs to someone else")
    worktree = row["worktree"]
    app = worktree + "/projects/yaarian"
    need(os.path.isfile(worktree + "/.git") and git(worktree, "rev-parse", "--show-toplevel").strip() == worktree, "not a worktree")
    need(git(worktree, "rev-parse", "HEAD").strip() == row["head"], "the commit changed since the list")
    need(git(worktree, "status", "--porcelain").strip() == "", "changed or untracked files")
    need(git(worktree, "log", "-g", "-1", "--format=%gd", "--date=unix").strip() == row["last_use"], "used in git since the list")
    lock = git(worktree, "show", "HEAD:projects/yaarian/package-lock.json").encode()
    with open(app + "/package-lock.json", "rb") as handle:
        need(hashlib.sha256(handle.read()).digest() == hashlib.sha256(lock).digest(), "package-lock.json is not the committed one")
    hidden = app + "/node_modules/.package-lock.json"
    need(os.path.isfile(hidden), "no install record")
    wanted = packages(app + "/package-lock.json")
    need(all(wanted.get(k) == v for k, v in packages(hidden).items()), "installed packages differ from package-lock.json")
    check_not_in_use(worktree)
    check_untouched(folder, os.lstat(hidden).st_mtime)
    return "all checks passed"


def main(argv: list[str]) -> int:
    if len(argv) != 3:
        print(__doc__)
        return 2
    try:
        print("ok      ", argv[2], check(argv[1], argv[2]))
        return 0
    except (Refused, OSError, ValueError, KeyError, subprocess.TimeoutExpired) as exc:
        print("LEFT    ", argv[2], exc)
        return 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
