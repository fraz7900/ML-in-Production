"""F-1: the delete order of revision 2, stopped after every step, with several intruders, then the repair of section 4."""
import json
import tarfile

from toylib import R2, add_item, git, listing, new_repo, pack, remove_listed, rename_noreplace

STEPS = ["rules", "log:set-aside", "rename", "compare", "log:deleting", "delete-half", "delete-rest", "log:deleted"]
INTRUDERS = ["none", "add-f", "mkdir", "prune", "gc", "prune+add", "add-f+prune+gc"]


def intruder(kind, main, item):
    made = {}
    if kind in ("prune", "prune+add"):
        git(main, "worktree", "prune")
    if kind == "gc":
        git(main, "gc", "-q", "--prune=now")
    if kind == "mkdir" and not item.exists():
        item.mkdir()
        (item / "note.txt").write_text("new note")
        made["file"] = item / "note.txt"
    if kind in ("add-f", "prune+add", "add-f+prune+gc") and not item.exists():
        plain = git(main, "worktree", "add", "-q", "--detach", str(item), "main", check=False)
        made["plain_add"] = plain.returncode
        if plain.returncode:
            git(main, "worktree", "add", "-q", "-f", "--detach", str(item), "main")
        (item / "data").mkdir()
        (item / "data" / "new.txt").write_text("new ignored work")
        made["file"] = item / "data" / "new.txt"
        git(item, "commit", "-q", "--allow-empty", "-m", "new detached commit")
        made["commit"] = git(item, "rev-parse", "HEAD").stdout.strip()
    if kind == "add-f+prune+gc":
        git(main, "worktree", "prune")
        git(main, "-c", "gc.reflogExpire=now", "gc", "-q", "--prune=now")
    return made


def run(stop_after, kind):
    base, main = new_repo(f"f1-{STEPS.index(stop_after)}-{kind}")
    item = add_item(base, main)
    aside = item.parent / ".offload-item-1"
    before = listing(item)
    tar = pack(base, main, item)
    log = []
    for step in STEPS:
        if step.startswith("log:"):
            log.append(step[4:])
        elif step == "rename":
            rename_noreplace(item, aside)
        elif step == "compare":
            with tarfile.open(tar) as t:
                names = {m.name[6:] for m in t.getmembers() if m.name.startswith("files/")}
            assert names == set(listing(aside))
        elif step == "delete-half":
            files = [n for n, h in before.items() if h != "dir"]
            remove_listed(aside, files[: len(files) // 2])
        elif step == "delete-rest":
            remove_listed(aside, list(listing(aside)))
            aside.rmdir()
        if step == stop_after:
            break
    made = intruder(kind, main, item)
    # repair, as the state table says
    state = log[-1] if log else "held"
    action = "nothing"
    if state == "set-aside" and aside.exists():
        try:
            rename_noreplace(aside, item)
            action = "renamed back"
        except OSError:
            action = "old path taken: both left"
    elif state == "deleting":
        action = "logged deleted" if not aside.exists() else "left for a new approval"
    # an ordinary person cleans up afterwards
    git(main, "worktree", "prune")
    git(main, "-c", "gc.reflogExpire=now", "gc", "-q", "--prune=now")
    res = {"stop": stop_after, "who": kind, "repair": action}
    if "file" in made:
        res["new file"] = made["file"].exists()
    if "commit" in made:
        res["new commit"] = git(item, "cat-file", "-e", made["commit"], check=False).returncode == 0
        res["plain add"] = "refused" if made["plain_add"] else "worked"
    on_disk = [p for p in (item, aside) if p.exists() and (p / "data" / "old.txt").exists()]
    res["old file"] = "disk+archive" if on_disk else "archive only"
    if on_disk and on_disk[0] == item:
        res["git in old item"] = "works" if git(item, "status", check=False).returncode == 0 else "BROKEN"
    return res


rows = [run(s, k) for s in STEPS for k in INTRUDERS]
(R2 / "f1_crash.json").write_text(json.dumps(rows, indent=1))
for r in rows:
    print(" | ".join(f"{k}={v}" for k, v in r.items()))
