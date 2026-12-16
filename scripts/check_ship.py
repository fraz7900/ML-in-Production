"""Validate the local ship ledgers and tracked files from the repository root."""

import json
import os
import re
import stat
import subprocess
from pathlib import Path
from typing import NoReturn

VALID_STATES = {"draft", "ready", "running", "reported", "in_review", "accepted", "rejected", "blocked"}
MAX_TRACKED_BYTES = 5 * 1024 * 1024


def reject_json_constant(token: str) -> NoReturn:
    raise ValueError(f"unexpected constant {token}")


def read_object(
    root: Path, path: Path, problems: list[str], *, optional: bool = False
) -> dict[str, object] | None:
    try:
        value = json.loads((root / path).read_text(encoding="utf-8"), parse_constant=reject_json_constant)
    except FileNotFoundError:
        if not optional:
            problems.append(f"{path}: file is missing")
        return None
    except OSError as exc:
        problems.append(f"{path}: cannot read file ({exc})")
        return None
    except (ValueError, RecursionError) as exc:
        problems.append(f"{path}: invalid JSON ({exc})")
        return None

    if not isinstance(value, dict):
        problems.append(f"{path}: expected a JSON object")
        return None
    return value


def check_status(root: Path, problems: list[str]) -> set[str]:
    path = Path("ship/status.json")
    status = read_object(root, path, problems, optional=True)
    if status is None:
        return set()

    schema = status.get("schema")
    if type(schema) is not int or schema != 1:
        problems.append(f"{path}: schema must be 1")

    tasks = status.get("tasks")
    if not isinstance(tasks, dict):
        problems.append(f"{path}: tasks must be an object")
        return set()

    for task_id, task in sorted(tasks.items()):
        state = task.get("state") if isinstance(task, dict) else None
        if not isinstance(state, str) or state not in VALID_STATES:
            problems.append(f"{path}: {task_id} has invalid state {state!r}")
    return set(tasks)


def check_reports(root: Path, tasks: set[str], problems: list[str]) -> None:
    for report_path in sorted((root / "ship/reports").glob("T-*.json")):
        if report_path.match("*.attempt-*.json"):
            continue
        path = report_path.relative_to(root)
        report = read_object(root, path, problems)
        if report is None:
            continue
        task = report.get("task")
        if not isinstance(task, str) or not task.strip():
            problems.append(f"{path}: task must be a non-empty string")
        elif task not in tasks:
            problems.append(f"{path}: unknown task {task!r}")


def check_storage(root: Path, tracked: set[str], problems: list[str]) -> None:
    path = Path("ship/storage.json")
    storage = read_object(root, path, problems, optional=True)
    if storage is None:
        return

    files = storage.get("files")
    if not isinstance(files, dict):
        problems.append(f"{path}: files must be an object")
        return

    for file, entry in sorted(files.items()):
        label = f"{path}: {file!r}"
        if os.path.relpath(root / file, root) in tracked:
            problems.append(f"{label} is listed in storage and tracked by git")
        if not isinstance(entry, dict):
            problems.append(f"{label}: entry must be an object")
            continue
        for name, length in (("sha256", 64), ("md5", 32)):
            digest = entry.get(name)
            if not isinstance(digest, str) or not re.fullmatch(rf"[0-9a-fA-F]{{{length}}}", digest):
                problems.append(f"{label}: invalid {name} (expected {length} hex digits)")
        size = entry.get("size")
        if type(size) is not int or size < 0:
            problems.append(f"{label}: invalid size (expected a non-negative integer)")
        drive_path = entry.get("drive_path")
        if not isinstance(drive_path, str) or not drive_path.strip():
            problems.append(f"{label}: invalid drive_path (expected a non-empty string)")


def tracked_files(root: Path, problems: list[str]) -> set[str]:
    try:
        result = subprocess.run(["git", "ls-files", "-z"], cwd=root, check=True, capture_output=True)
    except OSError as exc:
        problems.append(f"git ls-files failed: {exc}")
        return set()
    except subprocess.CalledProcessError as exc:
        problems.append(f"git ls-files failed: {os.fsdecode(exc.stderr).strip()}")
        return set()
    return {os.fsdecode(path) for path in result.stdout.split(b"\0") if path}


def check_tracked_files(root: Path, tracked: set[str], problems: list[str]) -> None:
    for file in sorted(tracked):
        if file.startswith("data/"):
            problems.append(f"{file!r} is tracked under data/")
        try:
            info = (root / file).lstat()
        except (FileNotFoundError, NotADirectoryError):
            continue
        except OSError as exc:
            problems.append(f"{file!r}: cannot check file size ({exc})")
            continue
        if stat.S_ISREG(info.st_mode) and info.st_size > MAX_TRACKED_BYTES:
            problems.append(f"{file!r} exceeds 5 MiB ({info.st_size} bytes). Use shipctl store.")


def main() -> int:
    root = Path.cwd()
    problems: list[str] = []
    tracked = tracked_files(root, problems)
    tasks = check_status(root, problems)
    check_reports(root, tasks, problems)
    check_storage(root, tracked, problems)
    check_tracked_files(root, tracked, problems)
    for problem in problems:
        print(problem)
    return int(bool(problems))


if __name__ == "__main__":
    raise SystemExit(main())
