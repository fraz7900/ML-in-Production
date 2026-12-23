"""Read-only, names and lstat only: what is in the author's cold worktrees outside node_modules."""
import collections
import fnmatch
import json
import os
import re
import stat
from multiprocessing import Pool
from pathlib import Path

HERE = Path(__file__).resolve().parent
COLD = json.loads((HERE.parent / "first_list.json").read_text())
EXTRA = ["*.p8", "*.mobileprovision", "*.ppk", "*.asc", "*.gpg", ".pgpass", "*service*account*.json", "*token*", "*.har", "*.cookie*", "cookies*",
         "AuthKey*", "*apikey*", "*api_key*", "*private*key*", "*.crt", "*.cer", "*transcript*", "rollout-*", "google-services.json"]
EXTRA_RE = re.compile("|".join(fnmatch.translate(n) for n in EXTRA), re.I)
AGENT_DIRS = {".gemini", ".antigravity", ".agy", ".cursor", ".copilot", ".config", ".docker", ".kube"}
CACHES = {".venv", ".mypy_cache", ".ruff_cache", ".pytest_cache", "__pycache__", "dist", "uv-cache", "npm-cache"}


def look(root):
    size, linked, xattr = collections.Counter(), 0, 0
    names, out_links, nested = [], [], []
    stack = [(root, "source and other")]
    while stack:
        folder, kind = stack.pop()
        try:
            entries = list(os.scandir(folder))
        except OSError as exc:
            return {"root": root, "error": str(exc)}
        for e in entries:
            rel = os.path.relpath(e.path, root)
            info = e.stat(follow_symlinks=False)
            if stat.S_ISLNK(info.st_mode):
                target = os.path.realpath(e.path)
                if not target.startswith(root + "/"):
                    out_links.append(rel)
                continue
            if stat.S_ISDIR(info.st_mode):
                if e.name == "node_modules":
                    if rel.startswith("data/") or not rel.startswith("projects/yaarian/"):
                        nested.append(rel)
                    continue
                if e.name in AGENT_DIRS:
                    names.append(rel + "/")
                sub = ".venv" if e.name == ".venv" else "data" if rel == "data" else "caches" if e.name in CACHES and kind != "data" else kind
                stack.append((e.path, sub))
                continue
            size[kind] += info.st_blocks * 512
            if kind == ".venv" and info.st_nlink > 1:
                linked += 1
            if kind == "data" and EXTRA_RE.match(e.name):
                names.append(rel)
    return {"root": root, "size": size, "linked": linked, "names": names, "out_links": out_links, "nested": nested, "venv": size[".venv"] > 0}


if __name__ == "__main__":
    with Pool(4) as pool:
        rows = list(pool.imap_unordered(look, COLD, chunksize=2))
    good = [r for r in rows if "error" not in r]
    total = sum((r["size"] for r in good), collections.Counter())
    print("worktrees", len(good), "errors", len(rows) - len(good))
    print("GiB outside node_modules:", {k: round(v / 2**30, 2) for k, v in total.most_common()})
    print("with .venv:", sum(r["venv"] for r in good), "of them with hard-linked files:", sum(r["linked"] > 0 for r in good))
    print("node_modules outside projects/yaarian:", sum(bool(r["nested"]) for r in good), [r["nested"][0] for r in good if r["nested"]][:6])
    leaving = [(os.path.basename(r["root"]), [x for x in r["out_links"] if not re.match(r"^\.venv/bin/python", x)][:2]) for r in good]
    leaving = [x for x in leaving if x[1]]
    print("links leading out, other than .venv/bin/python*:", len(leaving), leaving[:6])
    found = collections.Counter(re.sub(r"^.*/", "", n.rstrip("/")) for r in good for n in r["names"])
    print("names not on the note's list:", sum(bool(r["names"]) for r in good), "worktrees;", found.most_common(30))
