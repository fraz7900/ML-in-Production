"""Three gaps an implementer could fill the wrong way, on made-up folders under data/review-r2/."""
import os
import shutil
import tempfile

from toylib import R2, add_item, git, inside, new_repo, rename_noreplace

base = inside(tempfile.mkdtemp(prefix="gap-", dir=R2))

# 1. rename back when someone made an EMPTY folder at the old path: plain os.rename replaces it, RENAME_NOREPLACE does not
for label, move in (("os.rename", os.rename), ("renameat2 NOREPLACE", rename_noreplace)):
    src, dst = base / f"aside-{label[:2]}", base / f"old-{label[:2]}"
    src.mkdir(), dst.mkdir()
    ino = dst.stat().st_ino
    try:
        move(src, dst)
        print(f"1 {label}: replaced the other person's empty folder: {dst.stat().st_ino != ino}")
    except OSError as exc:
        print(f"1 {label}: refused ({exc.strerror})")

# 2. a file written after the comparison: whole-tree removal against removal of the compared names only
for label in ("rmtree", "listed names"):
    tree = base / ("t-" + label[:2])
    tree.mkdir()
    (tree / "old.txt").write_text("archived")
    compared = os.listdir(tree)
    (tree / "late.txt").write_text("written after the comparison, never archived")
    if label == "rmtree":
        shutil.rmtree(inside(tree))
    else:
        for name in compared:
            (tree / name).unlink()
        try:
            tree.rmdir()
        except OSError:
            pass
    print(f"2 {label}: late file survives: {(tree / 'late.txt').exists()}")

# 3. prune while the item is set aside, then a failure that renames it back: can the item ever pass section 2 rule 1 again?
repo, main = new_repo("gap-prune")
item = add_item(repo, main)
aside = item.parent / ".offload-item-1"
rename_noreplace(item, aside)
git(main, "worktree", "prune")
rename_noreplace(aside, item)
print("3 named by git worktree list after rename back:", str(item) in git(main, "worktree", "list", "--porcelain").stdout)
print("3 git status in it:", git(item, "status", check=False).stderr.strip()[:60])
