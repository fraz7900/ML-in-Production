"""Third batch of reviewer probes. RED means a hole. Made-up folders only (tmp_path)."""

import os
import socket
import subprocess
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools/yaarian-offload/tests"))
from offload_farm import Farm, git  # noqa: E402
from offload_stubs import load  # noqa: E402

LATER = timedelta(days=30)
classify = load("classify")


@pytest.fixture
def farm(tmp_path):
    return Farm(tmp_path)


def verdict(farm, name="t-001-x", **facts):
    code, items, _ = farm.judge(later=LATER, **facts)
    assert code == 0
    return items[name]["class"], items[name]["reasons"], items[name]["detail"]


def test_a_clean_filter_hides_what_only_the_folder_holds(farm):
    """The way nbstripout works: the committed file has no outputs, the file on disk has them."""
    folder = farm.worktree()
    git(farm.repo, "config", "filter.strip.clean", "grep -v ^OUTPUT")
    (farm.repo / ".git/info/attributes").write_text("code.txt filter=strip\n")
    (folder / "code.txt").write_text("made up\nOUTPUT of three hours of computing\n")
    git(folder, "add", "code.txt")
    found = verdict(farm)
    assert found[0] != "cold", found


def test_an_unpushed_commit_in_a_bare_repository_in_data(farm):
    folder = farm.worktree()
    bare = folder / "data" / "backup.git"
    bare.parent.mkdir()
    git(farm.repo, "clone", "-q", "--bare", "--no-hardlinks", str(farm.repo), str(bare))
    mine = git(bare, "commit-tree", "main^{tree}", "-p", "main", "-m", "only here")
    git(bare, "update-ref", "refs/heads/main", mine)
    found = verdict(farm)
    assert found[0] != "cold", found


def test_a_result_written_an_hour_ago(farm):
    """The last git command is old, a file in data/ is one hour old at the Google date."""
    folder = farm.worktree()
    file = folder / "data" / "result.csv"
    file.parent.mkdir()
    file.write_text("fresh\n")
    then = (datetime.now(UTC) + LATER - timedelta(hours=1)).timestamp()
    os.utime(file, (then, then))
    found = verdict(farm)
    assert found[0] != "cold", found


def test_control_a_force_pushed_branch_is_unpublished(farm):
    farm.worktree()
    farm.heads["agent/T-001-x"] = farm.heads["main"]
    assert verdict(farm)[1] == ["unpublished"]


def test_control_a_sparse_checkout_is_hidden(farm):
    folder = farm.worktree()
    (folder / "sub").mkdir()
    farm.heads["agent/T-001-x"] = farm.commit(folder, "sub/a.txt")
    git(folder, "sparse-checkout", "set", "nothing")
    assert "hidden" in verdict(farm)[1]


def test_control_excludes_in_the_configuration_do_not_hide_a_file(farm):
    folder = farm.worktree()
    (farm.base / "ex").write_text("mine.txt\n")
    git(farm.repo, "config", "core.excludesFile", str(farm.base / "ex"))
    git(farm.repo, "config", "status.showUntrackedFiles", "no")
    (folder / "mine.txt").write_text("x")
    assert verdict(farm)[1] == ["unknown_ignored"]


def test_control_a_bisect_and_an_fsmonitor_program(farm):
    folder = farm.worktree()
    mark = farm.base / "ran"
    hook = farm.base / "monitor"
    hook.write_text(f"#!/bin/sh\necho x > {mark}\n")
    hook.chmod(0o755)
    git(farm.repo, "config", "core.fsmonitor", str(hook))
    tree = git(folder, "-c", "core.fsmonitor=false", "rev-parse", "HEAD^{tree}")
    kept = git(folder, "-c", "core.fsmonitor=false", "commit-tree", tree, "-m", "bisect only")
    git(folder, "-c", "core.fsmonitor=false", "update-ref", "refs/bisect/bad", kept)
    assert verdict(farm)[1] == ["unpublished"]
    assert not mark.exists()


def test_the_sandbox_cannot_talk_to_a_socket_of_another_program(farm):
    """Only to know what a filter program could do in there."""
    path = str(farm.base / "s")
    server = socket.socket(socket.AF_UNIX)
    server.bind(path)
    server.listen(1)
    code = "import socket, sys\nsocket.socket(socket.AF_UNIX).connect(sys.argv[1])"
    command = [*classify.sandbox(str(farm.state / "class")), sys.executable, "-I", "-c", code, path]
    done = subprocess.run(command, capture_output=True)
    server.close()
    assert done.returncode != 0
