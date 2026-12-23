"""Does git, run in a second folder that carries the same .git file, take the worktree entry away from the first?

A: restored copy of an item, while a worktree at the old path uses the entry (new one, or the still held original).
B: git status in a worktree whose entry was last touched more than 24 hours ago, on a read-only file system (bwrap).
"""
import os
import shutil
import time

from toylib import ENV, R2, add_item, git, inside, new_repo, raw

OLD = time.time() - 3 * 86400


def gitdir_of(main):
    return (main / ".git" / "worktrees" / "item" / "gitdir").read_text().strip()


def case_a():
    base, main = new_repo("takeover")
    item = add_item(base, main)
    git(item, "commit", "-q", "--allow-empty", "-m", "unpushed detached work")
    commit = git(item, "rev-parse", "HEAD").stdout.strip()
    restored = base / "restored"
    shutil.copytree(item, restored, symlinks=True)   # what an unpack of the archive gives, .git file included
    os.utime(main / ".git" / "worktrees" / "item" / "gitdir", (OLD, OLD))
    print("A entry before      :", gitdir_of(main).replace(str(base), ""))
    git(restored, "status", "--porcelain")
    print("A after git status  :", gitdir_of(main).replace(str(base), ""), "(run in the restored copy)")
    (restored / "a.txt").write_text("changed in the copy\n")
    git(restored, "commit", "-qam", "commit made in the copy")
    moved = git(item, "rev-parse", "HEAD").stdout.strip() != commit
    print("A HEAD of the real worktree moved by a commit in the copy:", moved)
    print("A real worktree status now:", git(item, "status", "--porcelain").stdout.strip().splitlines())
    shutil.rmtree(inside(restored))                    # the rehearsal copy is thrown away
    git(main, "worktree", "prune")
    p = git(item, "status", check=False)
    print("A after copy removed + prune, git in the real worktree:", "works" if p.returncode == 0 else p.stderr.strip()[:90].replace(str(base), ""))
    git(main, "-c", "gc.reflogExpire=now", "gc", "-q", "--prune=now")
    print("A unpushed commit still there after gc:", git(main, "cat-file", "-e", commit, check=False).returncode == 0)


def case_b():
    for label, age in (("fresh entry", time.time()), ("entry 3 days old", OLD)):
        base, main = new_repo("readonly")
        item = add_item(base, main)
        f = main / ".git" / "worktrees" / "item" / "gitdir"
        os.utime(f, (age, age))
        inside(item)
        env = dict(ENV, GIT_OPTIONAL_LOCKS="0")
        p = raw(["bwrap", "--ro-bind", "/", "/", "--dev", "/dev", "git", "-C", str(item), "status", "--porcelain"], check=False, env=env)
        print(f"B read-only, {label}: exit {p.returncode} {p.stderr.strip()[:140].replace(str(base), '')}")
        m = f.stat().st_mtime
        p = raw(["git", "-C", str(item), "status", "--porcelain"], check=False, env=env)
        print(f"B writable,  {label}: exit {p.returncode}, entry file rewritten: {f.stat().st_mtime != m}")


case_a()
case_b()
