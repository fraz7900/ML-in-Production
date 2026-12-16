import json
import subprocess
import sys
from pathlib import Path

import pytest

CHECKER = Path(__file__).with_name("check_ship.py")
FIVE_MIB = 5 * 1024 * 1024


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    subprocess.run(["git", "init", "--quiet"], cwd=tmp_path, check=True)
    return tmp_path


def write_file(repo: Path, path: str, content: str) -> None:
    file = repo / path
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(content, encoding="utf-8")


def run_checker(repo: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run([sys.executable, str(CHECKER)], cwd=repo, capture_output=True, text=True)


def valid_storage_entry() -> dict[str, object]:
    return {"sha256": "a1" * 32, "md5": "B2" * 16, "size": 0, "drive_path": "remote:/file"}


def test_ship_files_are_optional(repo: Path) -> None:
    assert run_checker(repo).returncode == 0


def test_accepts_valid_ledgers_and_ignores_archived_reports(repo: Path) -> None:
    states = ["draft", "ready", "running", "reported", "in_review", "accepted", "rejected", "blocked"]
    tasks = {f"T-{index:03}": {"state": state} for index, state in enumerate(states, start=1)}
    write_file(repo, "ship/status.json", json.dumps({"schema": 1, "tasks": tasks}))
    write_file(repo, "ship/reports/T-001.json", '{"task": "T-001"}')
    write_file(repo, "ship/reports/T-001.attempt-1.json", "invalid json")
    write_file(repo, "ship/storage.json", json.dumps({"files": {"data/file": valid_storage_entry()}}))
    write_file(repo, "data/file", "untracked")
    with (repo / "at-limit").open("wb") as file:
        file.truncate(FIVE_MIB)
    subprocess.run(["git", "add", "--", "at-limit"], cwd=repo, check=True)

    result = run_checker(repo)
    assert result.returncode == 0, result.stdout + result.stderr


@pytest.mark.parametrize("schema", [2, True, "1", None])
def test_rejects_wrong_status_schema(repo: Path, schema: object) -> None:
    write_file(repo, "ship/status.json", json.dumps({"schema": schema, "tasks": {}}))

    result = run_checker(repo)
    assert result.returncode == 1
    assert "ship/status.json" in result.stdout
    assert "schema" in result.stdout


def test_lists_problems_across_ledgers_and_tracked_files(repo: Path) -> None:
    tracked_path = "data/large\nfile"
    write_file(repo, tracked_path, "")
    with (repo / tracked_path).open("wb") as file:
        file.truncate(FIVE_MIB + 1)
    subprocess.run(["git", "add", "--", tracked_path], cwd=repo, check=True)
    write_file(repo, "ship/status.json", '{"schema": 1, "tasks": {"T-001": {"state": "done"}}}')
    write_file(repo, "ship/reports/T-002.json", '{"task": "T-002"}')
    write_file(repo, "ship/reports/T-003.json", "invalid json")
    files = {tracked_path: {"sha256": "g" * 64, "md5": "a" * 31, "size": -1, "drive_path": ""}}
    write_file(repo, "ship/storage.json", json.dumps({"files": files}))

    result = run_checker(repo)
    assert result.returncode == 1
    for message in (
        "ship/status.json: T-001 has invalid state",
        "ship/reports/T-002.json: unknown task",
        "ship/reports/T-003.json: invalid JSON",
        "invalid sha256",
        "invalid md5",
        "invalid size",
        "invalid drive_path",
        "is listed in storage and tracked by git",
        "is tracked under data/",
        "exceeds 5 MiB",
    ):
        assert message in result.stdout


@pytest.mark.parametrize(
    ("path", "content", "message"),
    [
        ("ship/status.json", "{", "invalid JSON"),
        ("ship/status.json", "[]", "expected a JSON object"),
        ("ship/status.json", '{"schema": 1, "tasks": []}', "tasks must be an object"),
        ("ship/status.json", '{"schema": 1, "tasks": {"T-001": []}}', "invalid state"),
        ("ship/reports/T-001.json", "{}", "task must be a non-empty string"),
        ("ship/reports/T-001.json", '{"task": "T-001"}', "unknown task"),
        ("ship/storage.json", "{", "invalid JSON"),
        ("ship/storage.json", '{"files": []}', "files must be an object"),
        ("ship/storage.json", '{"files": {"file": []}}', "entry must be an object"),
    ],
)
def test_rejects_invalid_ledger_shapes(repo: Path, path: str, content: str, message: str) -> None:
    write_file(repo, path, content)

    result = run_checker(repo)
    assert result.returncode == 1
    assert path in result.stdout
    assert message in result.stdout


def test_requires_git_tracking_information(tmp_path: Path) -> None:
    result = run_checker(tmp_path)
    assert result.returncode == 1
    assert "git ls-files" in result.stdout
