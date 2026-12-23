"""Shared by the offload programs. Nothing here removes, renames or rewrites a file."""

import argparse
import hashlib
import json
import os
import re
import sys
from pathlib import Path

DONE, PARTIAL, STOPPED, WRONG_ARGUMENTS = 0, 2, 3, 64
RUN = re.compile(r"\d{8}t\d{6}z")
TOOL = Path(__file__).resolve().parent
DEFAULT_STATE = "~/.local/state/yaarian-offload"
ABSOLUTE_FIELDS = ("root", "repo")
TEXT_FIELDS = ("origin", "remote")
LIST_FIELDS = ("keep", "keep_prefixes", "package_names", "protected_names", "ignored_names")


class Stop(Exception):
    """A guard stops the run."""


class Parser(argparse.ArgumentParser):
    def error(self, message):
        self.print_usage(sys.stderr)
        self.exit(WRONG_ARGUMENTS, f"{self.prog}: {message}\n")


def parser(program: str) -> Parser:
    made = Parser(prog=program, allow_abbrev=False)
    made.add_argument("--paths", default=str(TOOL / "paths.json"))
    made.add_argument("--state", default=os.path.expanduser(DEFAULT_STATE))
    return made


def below(path: str, folder: str) -> bool:
    """The path is the folder or lies inside it."""
    return path == folder or path.startswith(folder.rstrip("/") + "/")


def run_id(text: str) -> str:
    if not RUN.fullmatch(text):
        raise argparse.ArgumentTypeError(f"not a run: {text!r}")
    return text


def run_parser(program: str) -> Parser:
    made = parser(program)
    made.add_argument("--run", required=True, type=run_id)
    return made


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def load_paths(file: str) -> tuple[dict, str]:
    """The path file and its hash. Raises OSError or ValueError."""
    raw = Path(file).read_bytes()
    paths = json.loads(raw)
    if not isinstance(paths, dict) or paths.get("format") != 1:
        raise ValueError("format is not 1")
    for field in ABSOLUTE_FIELDS + TEXT_FIELDS:
        value = paths.get(field)
        if not isinstance(value, str) or (field in ABSOLUTE_FIELDS and not os.path.isabs(value)):
            raise ValueError(f"wrong field: {field}")
    for field in LIST_FIELDS:
        value = paths.get(field)
        if not isinstance(value, list) or not all(isinstance(entry, str) and entry for entry in value):
            raise ValueError(f"wrong field: {field}")
    if not isinstance(paths.get("drive_folder_id"), str | None):
        raise ValueError("wrong field: drive_folder_id")
    normal = {field: os.path.normpath(paths[field]) for field in ABSOLUTE_FIELDS}
    return {**paths, **normal}, sha256(raw)


def tool_sha256(folder: Path = TOOL) -> str:
    """Hash over every program file, without the path list and the tests."""
    lines = []
    for path in folder.rglob("*"):
        name = path.relative_to(folder)
        if path.is_file() and str(name) != "paths.json" and not {"tests", "__pycache__"} & set(name.parts):
            lines.append(f"{sha256(path.read_bytes())}  {name.as_posix()}\n")
    return sha256("".join(sorted(lines)).encode())


def dumps(value) -> bytes:
    return (json.dumps(value, ensure_ascii=True, indent=1) + "\n").encode("ascii")


def sync_folder(folder: Path) -> None:
    descriptor = os.open(folder, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(descriptor)
    finally:
        os.close(descriptor)


def write_new(path: Path, data: bytes) -> None:
    """Create a file that does not exist yet and flush it. An existing name raises FileExistsError."""
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    try:
        rest = memoryview(data)
        while rest:
            rest = rest[os.write(descriptor, rest) :]
        os.fsync(descriptor)
    finally:
        os.close(descriptor)
    sync_folder(path.parent)
