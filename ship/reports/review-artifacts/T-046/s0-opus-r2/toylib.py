"""Made-up repositories for the T-046 r2 review. Every git call is checked to stay under data/review-r2/."""
import ctypes
import hashlib
import os
import subprocess
import tarfile
import tempfile
from pathlib import Path

R2 = Path("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-046-offload/data/review-r2").resolve()
ENV = {
    "PATH": "/usr/bin:/bin",
    "HOME": str(R2 / "fakehome"),
    "GIT_CONFIG_NOSYSTEM": "1",
    "GIT_CONFIG_GLOBAL": "/dev/null",
    "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.invalid",
    "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.invalid",
    "GIT_CEILING_DIRECTORIES": str(R2),
}
RENAME_NOREPLACE = 1
_libc = ctypes.CDLL(None, use_errno=True)


def inside(path):
    real = Path(os.path.realpath(path))
    if real != R2 and R2 not in real.parents:
        raise SystemExit(f"GUARD: {real} is outside {R2}")
    return real


def raw(args, check=True, env=None):
    p = subprocess.run(args, env=env or ENV, capture_output=True, text=True)
    if check and p.returncode:
        raise RuntimeError(f"{args}: {p.stderr.strip()}")
    return p


def git(where, *args, check=True):
    """git -C <full path>, only after proving that the common git dir is under data/review-r2/."""
    where = inside(where)
    probe = raw(["git", "-C", str(where), "rev-parse", "--path-format=absolute", "--git-common-dir"], check=False)
    if probe.returncode:
        if check:
            raise RuntimeError(f"no repository at {where}: {probe.stderr.strip()}")
        return probe
    inside(probe.stdout.strip())
    return raw(["git", "-C", str(where), *args], check=check)


def new_repo(label):
    (R2 / "fakehome").mkdir(parents=True, exist_ok=True)
    base = inside(tempfile.mkdtemp(prefix=label + "-", dir=R2))
    main = base / "main"
    raw(["git", "init", "-q", "-b", "main", str(main)])
    (main / ".gitignore").write_text("data/\n")
    (main / "a.txt").write_text("a\n")
    git(main, "add", "-A")
    git(main, "commit", "-qm", "one")
    (base / "wts").mkdir()
    return base, main


def add_item(base, main, name="item"):
    item = base / "wts" / name
    git(main, "worktree", "add", "-q", "--detach", str(item), "main")
    (item / "data").mkdir()
    (item / "data" / "old.txt").write_text("old ignored result\n")
    return item


def rename_noreplace(src, dst):
    inside(src), inside(dst)
    r = _libc.renameat2(-100, os.fsencode(str(src)), -100, os.fsencode(str(dst)), RENAME_NOREPLACE)
    if r:
        raise OSError(ctypes.get_errno(), "renameat2 refused", str(dst))


def listing(root):
    out = {}
    for d, dirs, files in os.walk(root):
        for n in sorted(dirs + files):
            p = Path(d) / n
            rel = str(p.relative_to(root))
            out[rel] = hashlib.sha256(p.read_bytes()).hexdigest() if p.is_file() else "dir"
    return out


def pack(base, main, item):
    tar = base / "drive.tar.gz"
    with tarfile.open(tar, "w:gz") as t:
        t.add(item, "files")
        t.add(main / ".git" / "worktrees" / item.name, "git-entry")
    return tar


def remove_listed(root, names):
    """Delete exactly the listed names, deepest first."""
    inside(root)
    for rel in sorted(names, key=lambda s: (-s.count("/"), s)):
        p = Path(root) / rel
        p.rmdir() if p.is_dir() and not p.is_symlink() else p.unlink()
