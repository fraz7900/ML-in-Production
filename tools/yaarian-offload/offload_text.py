"""The list in words for a person who is not a developer: one page first, details after it."""

from datetime import timedelta

from rules import ACCEPTED_FOR, QUIET, VOLUME_LIMIT, moment

NAME_LIMIT = 50
WORDS = {
    "packages": "has installed packages inside",
    "not_finished": "its work is not finished (no merged or closed pull request)",
    "open_pr": "has an open pull request (work waiting to be merged)",
    "unknown_ignored": "has files that are not saved on GitHub and are of an unknown kind",
    "idle": "was worked on in the last 48 hours",
    "protected": "has files that look like passwords, keys or private logs",
    "unpublished": "has saved work that is not on GitHub",
    "task_unknown": "its name does not say which task it belongs to",
    "task_mismatch": "its name and its branch name different tasks",
    "changed": "has changes that are not saved on GitHub",
    "hidden": "has files that git does not report as changed or new",
    "in_progress": "a git step (such as a rebase or a merge) was started there and not finished",
    "keep": "is on the list of folders to keep",
    "hold": "is held on purpose for now",
    "in_use": "a running program is using it",
    "container": "a Docker container is using it",
    "nested": "has another project copy inside",
    "link_out": "has a shortcut that points outside of it",
    "link_path": "is reached through a shortcut",
    "special_file": "has a file of a special kind",
    "xattr": "has files with extra properties that would be lost",
    "hard_link": "has a file that also exists under another name",
    "read_error": "could not be read completely",
    "name": "its name has unusual characters",
    "not_registered": "is not a registered copy of the project",
    "pointer": "its link to the project is missing or wrong",
    "origin": "is not connected to the expected GitHub project",
    "owner": "belongs to another user",
    "mount": "another disk is attached inside it",
    "facts": "information from GitHub, Docker or the system was incomplete",
}


def size(count: int) -> str:
    """As Windows shows it: 1 GB = 1024 * 1024 * 1024 bytes."""
    for unit, name in ((1024**3, "GB"), (1024**2, "MB")):
        if count >= unit:
            return f"{count / unit:.2f} {name}"
    return f"{count / 1024:.0f} KB"


def plain(name: str) -> str:
    """A name can hold line breaks or bytes that are no text; here it cannot start a line."""
    return ascii(name)[1:-1]


def many(count: int, noun: str = "folder") -> str:
    return f"{count} {noun}{'' if count == 1 else 's'}"


def total(items: list, field: str = "bytes") -> int:
    return sum(item[field] for item in items)


def overview(result: dict, facts: dict) -> list[str]:
    items = result["items"]
    movable = [item for item in items if item["class"] == "cold"]
    when = facts["google"].strftime("%d %b %Y, %H:%M UTC") if facts["google"] else "an unknown time"
    lines = [
        "THE PROJECT FOLDERS ON THIS COMPUTER: WHAT COULD GO TO GOOGLE DRIVE",
        f"As of {when}. This is only a list: nothing was moved, deleted or changed.",
        "",
        f"There are {many(len(items))}, mostly separate working copies of the project.",
        f"Together they take {size(total(items))} of disk space.",
        f"Of that, {size(total(items, 'packages_bytes'))} is installed packages (downloaded helper code):",
        "  they are deleted, never moved, because they can be downloaded again.",
        f"{many(len(movable))} could be moved to Google Drive today: {size(total(movable))}.",
        f"  Of that, {size(total(movable, 'github_bytes'))} is on GitHub already.",
    ]
    if result["shared_bytes"]:
        lines.append(
            f"Note: {size(result['shared_bytes'])} is shared with files elsewhere (such as a download "
            "cache) and may not be freed."
        )
    if any("facts" in item["reasons"] for item in items):
        lines.append("WARNING: the information was incomplete, so no folder counts as movable.")
    return lines


def held_back(items: list) -> list[str]:
    held = [item for item in items if item["class"] != "cold"]
    rows = []
    for reason in {reason for item in held for reason in item["reasons"]}:
        having = [item for item in held if reason in item["reasons"]]
        alone = sum(item["reasons"] == [reason] for item in having)
        rows.append((total(having), len(having), alone, WORDS.get(reason, reason)))
    lines = [
        "",
        f"WHAT HOLDS THE OTHERS BACK ({many(len(held))} cannot be moved today)",
        "A folder can have several reasons, so the lines add up to more than the total.",
        '"Only this" counts the folders that nothing else holds back.',
        "      size  folders  only this  reason",
    ]
    for amount, count, alone, words in sorted(rows, key=lambda row: (-row[0], row[3])):
        lines.append(f"{size(amount):>10}  {count:>7}  {alone:>9}  {words}")
    return lines


def free_at(item: dict, tasks: dict):
    """When time alone frees the folder, or None if it never does."""
    if item["class"] != "hot" or not set(item["reasons"]) <= {"idle", "not_finished"}:
        return None
    moments = []
    if "idle" in item["reasons"]:
        if not item["last_use"]:
            return None
        moments.append(moment(item["last_use"]) + QUIET)
    if "not_finished" in item["reasons"]:
        row = tasks.get(item["task"])
        if not row or row["event"] != "accept":
            return None
        moments.append(moment(row["ts"]) + ACCEPTED_FOR)
    return max(moments)


def forecast(items: list, facts: dict) -> list[str]:
    lines = ["", "WHAT BECOMES FREE BY ITSELF, IF NOTHING CHANGES"]
    incomplete = any("facts" in item["reasons"] for item in items)
    if incomplete or facts["google"] is None or facts["tasks"] is None:
        return [*lines, "This cannot be said, because the information was incomplete."]
    try:
        dated = [(free_at(item, facts["tasks"]), item) for item in items]
        for days in (7, 30):
            by = facts["google"] + timedelta(days=days)
            freed = [item for when, item in dated if when and when <= by]
            lines.append(f"- in the next {days} days: {many(len(freed))}, {size(total(freed))}")
    except (ValueError, TypeError, KeyError):
        return [*lines[:2], "This cannot be said, because a date could not be read."]
    lines.append("Only two waits end by themselves: 48 hours after the last work, and 7 days after a task")
    lines.append("was accepted. Everything else needs somebody to act.")
    return lines


def capped(rows: list) -> list[str]:
    left = len(rows) - NAME_LIMIT
    return rows[:NAME_LIMIT] + ([f"  ... and {left} more names (see the .json file)"] if left > 0 else [])


def movable_folders(items: list) -> list[str]:
    movable = sorted((item for item in items if item["class"] == "cold"), key=lambda item: -item["bytes"])
    lines = ["", f"FOLDERS THAT COULD BE MOVED TODAY ({len(movable)})", "      size  last used   name"]
    for item in movable:
        used = (item["last_use"] or "unknown")[:10]
        lines.append(f"{size(item['bytes']):>10}  {used}  {plain(item['name'])}")
    return lines


def data_names(items: list) -> list[str]:
    """Each name in a data folder once. A name that only few folders have is the unusual one: it is first."""
    found: dict[str, list] = {}  # name -> [folders, bytes, archive]
    left_out = 0
    for item in items:
        if item["class"] != "cold":
            continue
        left_out += item["data_left_out"]
        for one in item["data"]:
            row = found.setdefault(one["name"], [[], 0, False])
            row[0].append(item["name"])
            row[1] += one["bytes"]
            row[2] |= one["archive"]
    ordered = sorted(found.items(), key=lambda one: (not one[1][2], len(one[1][0]), -one[1][1], one[0]))
    rows = []
    for name, (folders, amount, archive) in ordered:
        where = plain(folders[0]) if len(folders) == 1 else many(len(folders))
        mark = "  [archive]" if archive else ""
        rows.append(f"{size(amount):>10}  {plain(name)}  (in {where}){mark}")
    lines = ["", "WHAT IS IN THE data/ FOLDERS OF THE MOVABLE FOLDERS (not on GitHub)"]
    lines.append("Archives first, then the names that fewest folders have.")
    lines += capped(rows) or ["  nothing"]
    if left_out:
        lines.append(f"  {left_out} more names in large folders are not counted here.")
    return lines


def others_and_limits(result: dict) -> list[str]:
    lines = ["", "NOT A COPY OF THE PROJECT"]
    strays = [item for item in result["items"] if "owner" in item]
    for item in strays:
        owner = plain(item["owner"])
        lines.append(f"  {plain(item['name'])}  {size(item['bytes'])}, belongs to {owner}")
    lines.append("  Nothing is done with it." if strays else "  none")
    lines += [
        "",
        "LIMITS OF THIS LIST",
        "- A named Docker volume that points at a folder cannot be recognised.",
        "- A password or key in a file with an ordinary name, or inside an archive, cannot be recognised.",
        "- Disk space freed here does not appear on the Windows drive until the Linux disk file is",
        "  compacted, which is a separate step.",
    ]
    if result["unreadable"]:
        lines.append(f"- {result['unreadable']} programs of other users could not be looked at.")
    others = (warning for warning in result["warnings"] if warning != VOLUME_LIMIT)  # said above
    return lines + [f"- Warning: {plain(warning)}" for warning in others]


def render(result: dict, facts: dict) -> str:
    items = result["items"]
    first = overview(result, facts) + held_back(items) + forecast(items, facts)
    details = ["", "=" * 30 + " DETAILS " + "=" * 30]
    details += movable_folders(items) + data_names(items) + others_and_limits(result)
    return "\n".join(first + details) + "\n"
