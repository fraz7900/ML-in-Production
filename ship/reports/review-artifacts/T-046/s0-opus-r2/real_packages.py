"""Read-only: the package rule of section 3 on real worktrees. lstat only, plus the two npm lockfiles.

usage: real_packages.py NAME...   (full detail)   |   real_packages.py --all   (counts over every worktree)
"""
import collections
import fnmatch
import json
import os
import re
import sys
from multiprocessing import Pool

ROOT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6"
APP = "projects/yaarian"
SLACK = 5
CACHES = (".vite", ".vitest-cache")
NAMES = [".env*", "*.env", "*.pem", "*.key", "*.p12", "*.pfx", "*.jks", "*.keystore", "*.kdbx", "id_rsa*", "id_ed25519*", "id_ecdsa*",
         "*credentials*", "auth.json", "hosts.yml", "rclone.conf", ".netrc", ".pypirc", ".npmrc", "*token*.json", "*secret*", "*password*",
         "*keypair*", "*_history", "*.jsonl"]
NAME_RE = re.compile("|".join(fnmatch.translate(n) for n in NAMES), re.I)
DIR_RE = re.compile(r"^(\.ssh|\.aws|\.gnupg|\.claude.*|\.codex.*)$", re.I)


def packages(path):
    with open(path, encoding="utf-8") as handle:
        found = json.load(handle)["packages"]
    return {k: (v.get("version"), v.get("integrity"), bool(v.get("link"))) for k, v in found.items() if "node_modules/" in k}


def tops(app):
    found = [os.path.join(app, "node_modules")]
    for group in ("apps", "packages", "services"):
        folder = os.path.join(app, group)
        if os.path.isdir(folder):
            found += [os.path.join(folder, n, "node_modules") for n in sorted(os.listdir(folder))]
    return [f for f in found if os.path.isdir(f) and not os.path.islink(f)]


def look(name):
    app = os.path.join(ROOT, name, APP)
    record = os.path.join(app, "node_modules", ".package-lock.json")
    if not os.path.isdir(os.path.join(app, "node_modules")):
        return None
    if not os.path.isfile(record):
        return {"name": name, "why": "no install record"}
    wanted, got = packages(os.path.join(app, "package-lock.json")), packages(record)
    limit = os.lstat(record).st_mtime + SLACK
    late, late_dirs, protected, files = collections.Counter(), collections.Counter(), set(), 0
    stack = tops(app)
    while stack:
        with os.scandir(stack.pop()) as entries:
            for e in entries:
                rel = os.path.relpath(e.path, app)
                cached = any(part in CACHES for part in rel.split("/"))
                info = e.stat(follow_symlinks=False)
                new = max(info.st_mtime, info.st_ctime) > limit
                if e.is_dir(follow_symlinks=False):
                    if DIR_RE.match(e.name):
                        protected.add(rel + "/")
                    if new and not cached:
                        late_dirs[rel] += 1
                    stack.append(e.path)
                    continue
                files += 1
                if NAME_RE.match(e.name):
                    protected.add(rel)
                if new and not cached:
                    late[rel] += 1
    differs = [k for k, v in got.items() if wanted.get(k) != v]
    absent = [k for k in wanted if k not in got]
    why = "record differs" if differs else ("newer file" if late else "pass")
    return {"name": name, "why": why, "files": files, "differs": differs[:4], "absent": len(absent), "late": sorted(late)[:6], "late_n": len(late),
            "late_dirs": sorted(late_dirs)[:6], "protected": sorted(protected)}


if __name__ == "__main__":
    everything = sys.argv[1:] == ["--all"]
    names = sorted(os.listdir(ROOT)) if everything else sys.argv[1:]
    with Pool(4) as pool:
        rows = [r for r in pool.imap_unordered(look, names, chunksize=1) if r]
    if not everything:
        for r in rows:
            print(json.dumps({**r, "protected": len(r.get("protected", []))}, indent=1))
    else:
        json.dump(rows, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "real_packages.json"), "w"))
        print("worktrees with packages:", len(rows), collections.Counter(r["why"] for r in rows))
        print("absent from the record (two-way comparison would refuse):", sum(1 for r in rows if r.get("absent")), "of", len(rows))
        place = collections.Counter(re.sub(r"/[^/]*$", "", p) for r in rows if r["why"] == "newer file" for p in r["late"])
        print("places of newer files:", place.most_common(12))
        print("newer FOLDERS among those that pass:", sum(1 for r in rows if r["why"] == "pass" and r["late_dirs"]))
        print("protected names per install:", collections.Counter(len(r.get("protected", [])) for r in rows))
        sets = collections.Counter(p for r in rows for p in r.get("protected", []))
        for p, n in sets.most_common(40):
            print(f"  {n:4} {p}")
