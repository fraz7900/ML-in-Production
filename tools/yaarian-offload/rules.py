"""Why is a folder below the root not finished? classify runs this inside bwrap.

It reads the facts and the folders, starts only git, and writes one new file, <state>/class/<run>.json.
In doubt a folder gets a reason.
"""

import fnmatch
import json
import os
import re
import stat
import subprocess
import sys
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import offload_common as common  # noqa: E402

MAX_FACTS_AGE = timedelta(minutes=30)
CLOCK_TOLERANCE = timedelta(minutes=1)
QUIET = timedelta(hours=48)
ACCEPTED_FOR = timedelta(days=7)
GIT_TIMEOUT_SECONDS = 600
DETAIL_LIMIT = 50
# The codes of design section 2, and a protected name, put an item in class "never".
NEVER = frozenset("name not_registered pointer origin link_path owner mount protected".split())
TASK = re.compile(r"(?<![a-z0-9])t-(\d+)(?![a-z0-9])", re.IGNORECASE)
SHA = re.compile(r"[0-9a-f]{40}")
NO_COMMIT = "0" * 40
NAME = re.compile(r"[a-z0-9-]+")
HOLD_MAX_AGE = timedelta(hours=24)
LEFT_OVER = ".offload-"
# The known limits, said in every list.
VOLUME_LIMIT = "a named volume of Docker that points at a folder cannot be recognised"
LIMITS = (
    VOLUME_LIMIT,
    "a program that works in a folder above these folders (such as the home folder) does not count",
    "a password or key in a file with an ordinary name, or inside an archive, cannot be recognised",
    "the date of a file is only taken as a sign of use, never as proof that nobody uses it",
)
# What an unfinished git operation leaves in the folder's git entry.
UNFINISHED = frozenset(
    "rebase-merge rebase-apply sequencer MERGE_HEAD MERGE_AUTOSTASH CHERRY_PICK_HEAD REVERT_HEAD "
    "BISECT_LOG".split()
)
# Files that tools write by themselves; a fresh one says nothing about use.
TOOL_CACHES = frozenset("__pycache__ .pytest_cache .hypothesis .ruff_cache .mypy_cache .coverage".split())
BARE_REPOSITORY = frozenset(("HEAD", "objects", "refs"))
# Settings of a repository that can hide work from git, or make git run a program.
FORBIDDEN_SETTING = re.compile(r"core\.worktree|filter\..*\.(clean|process)")


def git(folder: str, *args: str, stdin: str = "", accept: tuple = (0,)) -> tuple[int, bytes]:
    argv = ["git", "--no-optional-locks", "--no-replace-objects"]
    argv += ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "core.trustCtime=true"]
    argv += ["-c", "core.checkStat=default", "-c", "core.ignoreCase=false"]
    env = {name: value for name, value in os.environ.items() if not name.startswith("GIT_")}
    env |= {"GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_NOSYSTEM": "1"}
    try:
        done = subprocess.run(
            [*argv, "-C", folder, *args],
            input=stdin.encode(),
            capture_output=True,
            env=env,
            timeout=GIT_TIMEOUT_SECONDS,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as error:
        raise common.Stop(f"git {args[0]}: {error}") from error
    if done.returncode not in accept:
        shown = done.stderr[:500].decode("utf-8", "replace")
        raise common.Stop(f"git {args[0]} in {folder} ended with {done.returncode}: {shown}")
    return done.returncode, done.stdout


def present(folder: str, commits: set) -> set:
    """Those of the commits that the local copy has."""
    asked = sorted(commits)
    answers = git(folder, "cat-file", "--batch-check", stdin="".join(f"{sha}\n" for sha in asked))[1].split(
        b"\n"
    )
    if len(answers) != len(asked) + 1:
        raise common.Stop("git cat-file: not one answer for each commit")
    return {sha for sha, line in zip(asked, answers, strict=False) if line.split()[1:2] == [b"commit"]}


def beyond(folder: str, commits: set, excluded: set | frozenset) -> set:
    """Commits reachable from `commits` and from none of `excluded`."""
    lines = [*sorted(commits), *(f"^{sha}" for sha in sorted(excluded))]
    return set(
        git(folder, "rev-list", "--stdin", stdin="".join(f"{line}\n" for line in lines))[1].decode().split()
    )


def moment(text: str) -> datetime:
    found = datetime.fromisoformat(text)
    if not found.tzinfo:
        raise ValueError(text)
    return found


def _heads(raw: bytes) -> dict[str, str]:
    heads = {}
    *lines, rest = raw.decode("utf-8", "surrogateescape").split("\n")
    if rest:
        raise ValueError("the last line is cut off")
    for line in lines:
        sha, ref = line.split("\t", 1)
        if not SHA.fullmatch(sha):
            raise ValueError(line)
        heads[ref] = sha
    return heads


def _pulls(raw: bytes) -> list[dict]:
    pulls = json.loads(raw)
    for one in pulls:
        if not (SHA.fullmatch(one["headRefOid"]) and isinstance(one["headRefName"], str) and one["state"]):
            raise ValueError("pull request")
        int(one["number"])
    return pulls


def _containers(raw: bytes) -> list[str]:
    return [str(path) for container in json.loads(raw) for path in container["paths"]]


def _in_use(raw: bytes) -> dict:
    found = json.loads(raw)
    return {
        "paths": [str(path) for path in found["paths"]],
        "unreadable": int(found["unreadable"]),
        "own_unreadable": [int(pid) for pid in found["own_unreadable"]],
        "own_unreadable_names": [str(name) for name in found.get("own_unreadable_names", [])],
    }


def _tasks(raw: bytes) -> dict:
    return {name: {"event": row["event"], "ts": row["ts"]} for name, row in json.loads(raw).items()}


def _google(raw: bytes) -> datetime:
    return moment(json.loads(raw)["google_date"])


READERS = {
    "meta": ("meta.json", json.loads),
    "heads": ("heads.txt", _heads),
    "pulls": ("prs.json", _pulls),
    "containers": ("containers.json", _containers),
    "in_use": ("in_use.json", _in_use),
    "tasks": ("tasks.json", _tasks),
    "google": ("clock.json", _google),
}


def read_facts(folder: Path) -> dict:
    """Each fact, or None for one that is missing or cannot be read."""
    facts = {}
    for key, (name, reader) in READERS.items():
        try:
            facts[key] = reader((folder / name).read_bytes())
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            facts[key] = None
    return facts


def sound(facts: dict, expected: dict) -> bool:
    """All there, complete, made by this tool with this path list, and at most 30 minutes old."""
    if any(value is None for value in facts.values()):
        return False
    meta = facts["meta"]
    try:
        age = datetime.now(UTC) - moment(meta["ended"])
        same = all(meta[key] == value for key, value in expected.items())
    except (ValueError, KeyError, TypeError):
        return False
    return meta.get("complete") is True and same and -CLOCK_TOLERANCE <= age <= MAX_FACTS_AGE


@dataclass(frozen=True)
class Known:
    """What holds for every item of a run."""

    paths: dict
    facts: dict
    sound: bool
    registered: frozenset
    origin_ok: bool
    published: frozenset  # GitHub's heads that the local copy has
    open_only: frozenset  # commits of open pull requests that are not on main
    uid: int
    mounts: frozenset  # mount points
    held: frozenset  # names in hold.txt
    in_use: frozenset  # paths that processes hold
    containers: frozenset  # paths of container mounts and compose folders


def mount_points(table: str, own: str) -> frozenset:
    """Where something is mounted. `own` is the sandbox's mount for the class file."""
    points = set()
    with open(table, "rb") as handle:
        for line in handle:
            raw = re.sub(rb"\\([0-7]{3})", lambda code: bytes([int(code[1], 8)]), line.split()[4])
            points.add(os.fsdecode(raw))
    return frozenset(points - {own})


def read_hold(state: Path) -> tuple[frozenset, str | None]:
    """The names to hold, and a warning if the list is missing or old."""
    hold = state / "hold.txt"
    try:
        age = datetime.now(UTC) - datetime.fromtimestamp(hold.stat().st_mtime, UTC)
        lines = hold.read_text("utf-8", "surrogateescape").split("\n")
    except FileNotFoundError:
        return frozenset(), "hold.txt is missing: agents that are idle are not known"
    names = frozenset(line.strip() for line in lines if line.strip())
    return names, "hold.txt is older than 24 hours" if age > HOLD_MAX_AGE else None


def survey(paths: dict, facts: dict, good: bool, uid: int, mounts: frozenset, held: frozenset) -> Known:
    repo = paths["repo"]
    refuse_settings(repo)
    records = git(repo, "worktree", "list", "--porcelain", "-z")[1].decode("utf-8", "surrogateescape")
    registered = frozenset(field[9:] for field in records.split("\0") if field.startswith("worktree "))
    origin = git(repo, "config", "--get", "remote.origin.url")[1].decode("utf-8", "replace").rstrip("\n")

    heads = facts["heads"] or {}
    main = heads.get("refs/heads/main")
    open_heads = {one["headRefOid"] for one in facts["pulls"] or [] if one["state"] == "OPEN"}
    wanted = set(heads.values()) | open_heads
    here = present(repo, wanted) if wanted else set()
    # Without main and every open head, "is this commit part of an open pull request" has no answer.
    whole = main in here and open_heads <= here
    open_only = beyond(repo, open_heads & here, {main}) if whole and open_heads else set()
    containers = facts["containers"] or []
    return Known(
        paths,
        facts,
        good and whole,
        registered,
        origin == paths["origin"],
        frozenset(set(heads.values()) & here),
        frozenset(open_only),
        uid,
        mounts,
        held,
        frozenset((facts["in_use"] or {}).get("paths", [])),
        # A mount source may lead over a link: both readings count.
        frozenset([*containers, *(os.path.realpath(path) for path in containers)]),
    )


class Findings:
    """The reasons of one item and, for each reason, the paths behind it."""

    def __init__(self, package_names: list[str]):
        self.reasons: set[str] = set()
        self.paths: dict[str, set[str]] = {}
        self.package_names = frozenset(package_names)

    def clip(self, path: str) -> str:
        """No name from inside a package folder is written."""
        parts = path.rstrip("/").split("/")
        for index, part in enumerate(parts):
            if part in self.package_names:
                return "/".join(parts[: index + 1])
        return "/".join(parts)

    def add(self, reason: str, paths=()) -> None:
        self.reasons.add(reason)
        for path in paths:
            self.paths.setdefault(reason, set()).add(self.clip(path))

    def in_package_folder(self, path: str) -> bool:
        """A folder on the way carries a package name; a file or link that only has the name is none."""
        parts = path.split("/")
        return bool(self.package_names & set(parts[:-1]))

    def detail(self) -> tuple[dict[str, list[str]], dict[str, int]]:
        """One list for each reason, each with its own limit, so that no reason hides another."""
        ordered = {reason: sorted(paths) for reason, paths in sorted(self.paths.items())}
        shown = {reason: paths[:DETAIL_LIMIT] for reason, paths in ordered.items()}
        left_out = {reason: len(paths) - DETAIL_LIMIT for reason, paths in ordered.items()}
        return shown, {reason: count for reason, count in left_out.items() if count > 0}


@dataclass(frozen=True)
class Tree:
    """What the walk needs to judge one entry of an item."""

    item: str
    device: int
    tracked: set
    folders: set  # folders that hold a tracked file
    patterns: list  # protected names
    named: set | None  # what `git status` names as untracked or ignored; None where git was not asked
    since: float | None  # a file changed after this moment is a sign of use
    fresh: dict  # path -> time of change, of the files that are one


def covered(path: str, named: set) -> bool:
    """The path, or a folder above it, is one that `git status` named."""
    parts = path.split("/")
    return any("/".join(parts[:end]) in named for end in range(1, len(parts) + 1))


def not_tracked(tree: Tree, relative: str, info: os.stat_result, found: Findings) -> None:
    """A file on disk that `ls-files` does not name: git must name it, and a fresh one is a sign of use."""
    if tree.named is not None and not covered(relative, tree.named):
        found.add("hidden", [relative])
    fresh = tree.since is not None and info.st_mtime > tree.since
    if fresh and not TOOL_CACHES & set(relative.split("/")):
        tree.fresh[relative] = info.st_mtime


def is_protected(name: str, patterns: list) -> bool:
    lower = name.lower()
    return any(fnmatch.fnmatchcase(lower, pattern.lower()) for pattern in patterns)


def look_at(tree: Tree, relative: str, found: Findings) -> bool:
    """The reasons of one entry on disk; True for a folder to go into."""
    path = f"{tree.item}/{relative}"
    name = os.path.basename(relative)
    info = os.lstat(path)
    folder = stat.S_ISDIR(info.st_mode)
    if os.listxattr(path, follow_symlinks=False):
        found.add("xattr", [relative])
    if not folder and info.st_nlink > 1:
        found.add("hard_link", [relative])
    if relative == ".git":  # the item's own pointer, judged by worktree_entry
        return False
    # git names what it tracks; everything else is untracked or ignored.
    if relative not in (tree.folders if folder else tree.tracked) and is_protected(name, tree.patterns):
        found.add("protected", [relative])
    if name == ".git":
        found.add("nested", [relative])
    if folder:
        if info.st_dev != tree.device:
            found.add("mount", [relative])
            return False
        if name in found.package_names:
            found.add("packages", [relative])  # nothing inside is read or named
            return False
        return True
    if relative not in tree.tracked:
        not_tracked(tree, relative, info, found)
    if stat.S_ISLNK(info.st_mode):
        if not common.below(os.path.realpath(path), os.path.realpath(tree.item)):
            found.add("link_out", [relative])
    elif not stat.S_ISREG(info.st_mode):
        found.add("special_file", [relative])
    return False


def walk(
    item: str,
    tracked: set,
    found: Findings,
    patterns: list,
    named: set | None = None,
    since: float | None = None,
) -> dict:
    """Every entry on disk, package folders excepted. No file is opened and no link followed.

    Returns the files that are a sign of use, with their times.
    """
    folders = {name[:index] for name in tracked for index, letter in enumerate(name) if letter == "/"}
    try:
        tree = Tree(item, os.lstat(item).st_dev, tracked, folders, patterns, named, since, {})
        if os.listxattr(item, follow_symlinks=False):
            found.add("xattr", ["."])
    except OSError:
        found.add("read_error", ["."])
        return {}
    pending = [""]
    while pending:
        folder = pending.pop()
        try:
            names = os.listdir(f"{item}/{folder}")
        except OSError:
            found.add("read_error", [folder or "."])
            continue
        if BARE_REPOSITORY <= set(names):
            found.add("nested", [folder or "."])
        for name in names:
            relative = f"{folder}/{name}" if folder else name
            try:
                if look_at(tree, relative, found):
                    pending.append(relative)
            except OSError:
                found.add("read_error", [relative])
    return tree.fresh


def worktree_entry(item: str, repo: str) -> str | None:
    """The folder in .git/worktrees, if the item's .git is a plain file that points there and back."""
    dot_git = item + "/.git"
    try:
        if not stat.S_ISREG(os.lstat(dot_git).st_mode):
            return None
        text = Path(dot_git).read_text("utf-8", "surrogateescape")
        if not text.startswith("gitdir: "):
            return None
        entry = os.path.realpath(os.path.join(item, text[len("gitdir: ") :].rstrip("\n")))
        if os.path.dirname(entry) != os.path.realpath(repo + "/.git/worktrees"):
            return None
        back = Path(entry, "gitdir").read_text("utf-8", "surrogateescape").rstrip("\n")
        return entry if os.path.realpath(os.path.join(entry, back)) == os.path.realpath(dot_git) else None
    except OSError:
        return None


def head_log(entry: str) -> tuple[set[str], datetime | None]:
    """Every commit in the worktree's own logs/HEAD, and the time of its newest line."""
    try:
        raw = Path(entry, "logs", "HEAD").read_bytes()
    except FileNotFoundError:
        return set(), None
    commits, times = set(), []
    for line in raw.split(b"\n"):
        if not line:
            continue
        fields = line.split(b"\t", 1)[0].decode("utf-8", "surrogateescape").split()
        if len(fields) < 4 or not all(SHA.fullmatch(sha) for sha in fields[:2]):
            raise ValueError("logs/HEAD")
        commits.update(sha for sha in fields[:2] if sha != NO_COMMIT)
        times.append(int(fields[-2]))
    return commits, datetime.fromtimestamp(max(times), UTC) if times else None


def refuse_settings(folder: str) -> None:
    """A setting that would make git's answers untrue, or run a program, stops the whole run."""
    # The whole list, not `--get-regexp`: that says "none" with exit 1, as a failing git can too.
    listed = git(folder, "config", "--list", "--name-only", "-z")[1].decode("utf-8", "replace")
    found = sorted({name for name in listed.split("\0") if FORBIDDEN_SETTING.fullmatch(name)})
    if found:
        raise common.Stop(f"{folder} has a git setting that is not allowed: {', '.join(found)}")


def file_states(item: str, found: Findings, ignored_names: list) -> tuple[set[str], set[str]]:
    """`changed`, `hidden`, `unknown_ignored` and gitlinks.

    Returns the tracked names, and the names that `git status` gives as untracked or ignored.
    """
    refuse_settings(item)
    status = git(item, "status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignored=matching")[1]
    fields = iter(status.decode("utf-8", "surrogateescape").split("\0"))
    named = set()
    for field in fields:
        if field.startswith(("!!", "??")):
            named.add(field[3:].rstrip("/"))
        if field.startswith("!!"):
            # What lies in a package folder has its own reason, `packages`.
            known_name = set(field[3:].rstrip("/").split("/")) & set(ignored_names)
            if not known_name and not found.in_package_folder(field[3:]):
                found.add("unknown_ignored", [field[3:]])
            continue
        if not field:
            continue
        if "R" in field[:2] or "C" in field[:2]:
            next(fields, None)  # the old name of a rename or copy
        found.add("changed", [field[3:]])
    # One line for each tracked file: "<letter> <mode> <object> <stage>\t<path>".
    listed = git(item, "ls-files", "-v", "-s", "-z")[1].decode("utf-8", "surrogateescape").split("\0")
    rows = [(line.split(" ", 2)[:2], line.split("\t", 1)[1]) for line in listed if line]
    hidden = [path for (letter, _), path in rows if letter.islower() or letter == "S"]
    if hidden:
        found.add("hidden", hidden)
    gitlinks = [path for (_, mode), path in rows if mode == "160000"]
    if gitlinks:
        found.add("nested", gitlinks)
    return {path for _, path in rows}, named


def accepted(task: str | None, known: Known) -> bool:
    row = (known.facts["tasks"] or {}).get(task)
    if not row or row["event"] != "accept" or not known.facts["google"]:
        return False
    try:
        return known.facts["google"] - moment(row["ts"]) >= ACCEPTED_FOR
    except (ValueError, TypeError):
        return False


def entry_reasons(entry: str, found: Findings) -> None:
    """What the folder's git entry says by the names in it: a lock, or a git operation not finished."""
    try:
        names = set(os.listdir(entry))
    except OSError:
        found.add("read_error", [".git"])
        return
    if "locked" in names:
        found.add("hold")
    if UNFINISHED & names:
        found.add("in_progress", sorted(UNFINISHED & names))


def finished_by(item: str, head: str, pull: dict) -> bool:
    """A closed or merged pull request finishes the folder only if it holds everything up to HEAD."""
    tip = pull["headRefOid"]
    if pull["state"] not in ("MERGED", "CLOSED"):
        return False
    return tip == head or bool(present(item, {tip})) and not beyond(item, {head}, {tip})


def git_reasons(item: str, entry: str, number: int | None, found: Findings, known: Known) -> tuple:
    """The reasons that need git in the item itself.

    Returns what the list shows of it, the tracked names and the names that `git status` gives.
    """
    entry_reasons(entry, found)
    tracked, named = file_states(item, found, known.paths["ignored_names"])
    # Exit 1 is a branch without a commit: a normal state, and nothing to compare with.
    code, out = git(item, "rev-parse", "-q", "--verify", "HEAD", accept=(0, 1))
    head = out.decode().strip() if code == 0 else None
    if head is None:
        found.add("unpublished")
    code, ref = git(item, "symbolic-ref", "-q", "HEAD", accept=(0, 1))
    branch = ref.decode("utf-8", "surrogateescape").strip().removeprefix("refs/heads/") if code == 0 else None
    own_refs = git(item, "for-each-ref", "--format=%(objectname)", "refs/worktree", "refs/bisect")[1].decode()

    try:
        logged, last_use = head_log(entry)
    except (OSError, ValueError, OverflowError):
        found.add("read_error", ["logs/HEAD"])
        logged, last_use = set(), None
    commits = {*([head] if head else []), *logged, *own_refs.split()}
    here = present(item, commits)
    if commits - here or beyond(item, here, known.published):
        found.add("unpublished")

    pulls = known.facts["pulls"]
    own = [one for one in pulls or [] if one["headRefName"] == branch or one["headRefOid"] == head]
    if branch is not None and number is not None and {int(n) for n in TASK.findall(branch)} != {number}:
        found.add("task_mismatch")
    if head in known.open_only or any(one["state"] == "OPEN" and one["headRefName"] == branch for one in own):
        found.add("open_pr")
    finished = head is not None and any(finished_by(item, head, one) for one in own)
    task = None if number is None else f"T-{number:03d}"
    if pulls is not None and not finished and not accepted(task, known):
        found.add("not_finished")
    google = known.facts["google"]
    if last_use is None or (google and google - last_use < QUIET):
        found.add("idle")
    shown = {
        "head": head,
        "branch": branch,
        "prs": sorted(one["number"] for one in own),
        "last_use": last_use and stamp(last_use),
    }
    return shown, tracked, named


def stamp(value: datetime) -> str:
    return value.strftime("%Y-%m-%dT%H:%M:%SZ")


def signs_of_use(shown: dict, fresh: dict, found: Findings) -> dict:
    """A fresh file holds the folder back like fresh work, and counts as its last use."""
    if not fresh:
        return shown
    found.add("idle", fresh)
    newest = stamp(datetime.fromtimestamp(max(fresh.values()), UTC))
    return {**shown, "last_use": max(newest, shown["last_use"] or newest)}


def place_reasons(name: str, item: str, found: Findings, known: Known) -> None:
    """The reasons that come from the name, the place and who is using it."""
    if not NAME.fullmatch(name):
        found.add("name")
    if name in known.paths["keep"] or name.startswith(tuple(known.paths["keep_prefixes"])):
        found.add("keep")
    if name in known.held:
        found.add("hold")
    real = os.path.realpath(item)
    if real != item:
        found.add("link_path")
    try:
        if os.lstat(item).st_uid != known.uid:
            found.add("owner")
    except OSError:
        found.add("read_error", ["."])
    forms = {item, real}
    if any(common.below(point, form) for point in known.mounts for form in forms):
        found.add("mount")
    if any(common.below(path, form) for path in known.in_use for form in forms):
        found.add("in_use")
    # A container can write into the item from a mount above it, too.
    if any(
        common.below(path, form) or common.below(form, path) for path in known.containers for form in forms
    ):
        found.add("container")


def judge(name: str, known: Known) -> dict:
    """One direct child of the root, with all its reasons."""
    found = Findings(known.paths["package_names"])
    item = f"{known.paths['root']}/{name}"
    numbers = {int(n) for n in TASK.findall(name)}
    number = numbers.pop() if len(numbers) == 1 else None
    if number is None:
        found.add("task_unknown")
    elif any(
        one["state"] == "OPEN" and number in {int(n) for n in TASK.findall(one["headRefName"])}
        for one in known.facts["pulls"] or []
    ):
        found.add("open_pr")
    place_reasons(name, item, found, known)

    real_folder = os.path.isdir(item) and not os.path.islink(item)
    entry = worktree_entry(item, known.paths["repo"]) if real_folder else None
    if item not in known.registered:
        found.add("not_registered")
    if entry is None:
        found.add("pointer")
    if not known.origin_ok:
        found.add("origin")
    shown, tracked, named = {"head": None, "branch": None, "prs": [], "last_use": None}, set(), None
    if entry and item in known.registered:
        shown, tracked, named = git_reasons(item, entry, number, found, known)
    if real_folder:
        google = known.facts["google"]
        since = (google - QUIET).timestamp() if google else None
        fresh = walk(item, tracked, found, known.paths["protected_names"], named, since)
        shown = signs_of_use(shown, fresh, found)
    if not known.sound:
        found.add("facts")

    detail, left_out = found.detail()
    kind = "never" if found.reasons & NEVER else "hot" if found.reasons else "cold"
    return {
        "name": name,
        "class": kind,
        "reasons": sorted(found.reasons),
        "detail": detail,
        "detail_left_out": left_out,
        "task": None if number is None else f"T-{number:03d}",
        **shown,
    }


def unreadable_warning(pids: list, names: list) -> str:
    """With the program, so that a reader sees whether an agent is among them."""
    known = [*names, *["unknown"] * len(pids)]
    listed = ", ".join(f"{name} ({pid})" for name, pid in zip(known, pids, strict=False))
    return f"what these programs of this user are using could not be seen: {listed}"


def classify(paths: dict, header: dict, state: Path, uid: int, mountinfo: str) -> tuple[dict, bool]:
    facts = read_facts(state / "facts" / header["run"])
    expected = {key: header[key] for key in ("run", "tool_sha256", "paths_sha256")}
    mounts = mount_points(mountinfo, os.path.realpath(state / "class"))
    held, hold_warning = read_hold(state)
    known = survey(paths, facts, sound(facts, expected), uid, mounts, held)
    in_use = facts["in_use"] or {"unreadable": None, "own_unreadable": []}
    names = sorted(os.listdir(paths["root"]))
    warnings = [*LIMITS]
    if hold_warning:
        warnings.append(hold_warning)
    if in_use["own_unreadable"]:
        warnings.append(unreadable_warning(in_use["own_unreadable"], in_use["own_unreadable_names"]))
    warnings += [f"left over from a deletion: {name}" for name in names if name.startswith(LEFT_OVER)]
    items = [judge(name, known) for name in names]
    return {**header, "warnings": warnings, "unreadable": in_use["unreadable"], "items": items}, known.sound


def main(
    argv: list[str] | None = None, uid: int | None = None, mountinfo: str = "/proc/self/mountinfo"
) -> int:
    arguments = common.run_parser("rules").parse_args(argv)
    try:
        paths, paths_sha256 = common.load_paths(arguments.paths)
    except (OSError, ValueError) as error:
        print(f"classify: the path file is unusable: {error}", file=sys.stderr)
        return common.WRONG_ARGUMENTS
    state = Path(arguments.state)
    header = {
        "format": 1,
        "run": arguments.run,
        "tool_sha256": common.tool_sha256(),
        "paths_sha256": paths_sha256,
    }
    target = state / "class" / f"{arguments.run}.json"
    try:
        owner = os.getuid() if uid is None else uid
        result, good = classify(paths, header, state, owner, mountinfo)
        common.write_new(target, common.dumps(result))
    except (common.Stop, OSError) as error:
        print(f"classify: stopped: {error}", file=sys.stderr)
        return common.STOPPED
    print(target)
    return common.DONE if good else common.PARTIAL


if __name__ == "__main__":
    sys.exit(main())
