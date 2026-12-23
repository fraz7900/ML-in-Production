"""Reviewer probes for T-046 S1a at 4702a3cc. Each asserts what the spec wants: RED means a hole.

Run from the repository root: python3 -m pytest -q data/s1a-opus-r1/test_wrongly_cold.py
Made-up folders only (tmp_path)."""

import os
import subprocess
import sys
from datetime import timedelta
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools/yaarian-offload/tests"))
from offload_farm import GIT_ENV, Farm, git  # noqa: E402
from offload_stubs import pull  # noqa: E402

LATER = timedelta(days=30)  # the Google date lies after every made-up line of a git log


@pytest.fixture
def farm(tmp_path):
    return Farm(tmp_path)


def verdict(farm, name="t-001-x", **facts):
    code, items, _ = farm.judge(later=LATER, **facts)
    assert code == 0
    return items[name]["class"], items[name]["reasons"]


def refused(found):
    assert found[0] != "cold", found


def test_control_the_plain_folder_is_cold(farm):
    farm.worktree()
    assert verdict(farm) == ("cold", [])


# --- git operations in progress ------------------------------------------------


def rebase_stopped_at_edit(folder, *more):
    env = {**os.environ, **GIT_ENV, "GIT_SEQUENCE_EDITOR": "sed -i s/^pick/edit/"}
    return subprocess.run(
        ["git", "-C", str(folder), "rebase", "-i", *more, "HEAD~1"], env=env, capture_output=True, text=True
    )


def test_uncommitted_work_in_the_autostash_of_a_stopped_rebase(farm):
    folder = farm.worktree()
    (folder / "code.txt").write_text("a day of work, never committed\n")
    done = rebase_stopped_at_edit(folder, "--autostash")
    assert done.returncode == 0 and "Created autostash" in done.stdout + done.stderr
    saved = farm.repo / ".git/worktrees/t-001-x/rebase-merge/autostash"
    kept = git(folder, "show", saved.read_text().strip() + ":code.txt")
    assert kept == "a day of work, never committed"
    assert git(farm.repo, "stash", "list") == ""  # nowhere else
    assert git(folder, "status", "--porcelain") == ""
    refused(verdict(farm))


def test_a_rebase_in_progress_without_an_autostash(farm):
    folder = farm.worktree()
    assert rebase_stopped_at_edit(folder).returncode == 0
    refused(verdict(farm))


def test_patches_of_a_stopped_git_am(farm):
    folder = farm.worktree()
    patch = farm.base / "work.patch"
    patch.write_text(
        "From 1111111111111111111111111111111111111111 Mon Sep 17 00:00:00 2001\nFrom: a <a@b.invalid>\n"
        "Date: Tue, 1 Dec 2026 00:00:00 +0000\nSubject: [PATCH] work\n\n---\n code.txt | 2 +-\n\n"
        "diff --git a/code.txt b/code.txt\n--- a/code.txt\n+++ b/code.txt\n@@ -1 +1 @@\n-not there\n+new work\n--\n2\n"
    )
    done = subprocess.run(
        ["git", "-C", str(folder), "am", str(patch)], env={**os.environ, **GIT_ENV}, capture_output=True
    )
    assert done.returncode != 0
    assert (farm.repo / ".git/worktrees/t-001-x/rebase-apply/0001").exists()
    refused(verdict(farm))


# --- files on disk that git status does not name --------------------------------


def gitlink(farm):
    """A nested clone that was added by accident: the commit holds only a link (mode 160000)."""
    other = farm.base / "clone"
    other.mkdir()
    git(other, "init", "-q", "-b", "main")
    farm.commit(other, "a.txt")
    folder = farm.worktree()
    sha = git(other, "rev-parse", "HEAD")
    git(folder, "update-index", "--add", "--cacheinfo", f"160000,{sha},experiments")
    git(folder, "commit", "-q", "-m", "adds a nested clone by accident")
    farm.heads["agent/T-001-x"] = git(folder, "rev-parse", "HEAD")
    (folder / "experiments").mkdir(exist_ok=True)
    return folder


def test_control_an_empty_gitlink_folder_is_cold(farm):
    gitlink(farm)
    assert verdict(farm) == ("cold", [])


def test_new_files_inside_a_gitlink_folder(farm):
    folder = gitlink(farm)
    (folder / "experiments" / "results.csv").write_text("only here\n")
    refused(verdict(farm))


def test_a_second_file_that_differs_in_capitals_with_ignorecase(farm):
    folder = farm.worktree()
    git(farm.repo, "config", "core.ignoreCase", "true")
    (folder / "Code.txt").write_text("only here\n")
    refused(verdict(farm))


def test_core_worktree_of_the_folder_points_at_a_clean_copy(farm):
    folder = farm.worktree()
    git(farm.repo, "config", "extensions.worktreeConfig", "true")
    clean = farm.base / "clean"
    git(folder, "checkout-index", "-a", f"--prefix={clean}/")
    (folder / "code.txt").write_text("changed only here\n")
    (folder / "new.txt").write_text("new only here\n")
    git(folder, "config", "--worktree", "core.worktree", str(clean))
    refused(verdict(farm))


def test_a_clean_filter_hides_a_change(farm):
    folder = farm.worktree()
    git(farm.repo, "config", "filter.strip.clean", "grep -v ^OUTPUT")
    (farm.repo / ".git/info/attributes").write_text("code.txt filter=strip\n")
    (folder / "code.txt").write_text("made up\nOUTPUT of three hours of computing\n")
    refused(verdict(farm))


def test_a_changed_file_of_equal_size_with_its_old_date(farm):
    folder = farm.worktree()
    git(farm.repo, "config", "core.trustctime", "false")
    git(farm.repo, "config", "core.checkStat", "minimal")
    file = folder / "code.txt"
    os.utime(file, ns=(10**18, 10**18))
    git(folder, "update-index", "--refresh")
    file.write_text("mode up\n")
    os.utime(file, ns=(10**18, 10**18))
    refused(verdict(farm))


# --- commits ---------------------------------------------------------------------


def test_an_unpushed_commit_behind_a_graft(farm):
    folder = farm.worktree()
    pushed = farm.heads["agent/T-001-x"]
    mine = farm.commit(folder, "later.txt")
    side = git(farm.repo, "commit-tree", f"{pushed}^{{tree}}", "-p", mine, "-m", "graft")
    git(farm.repo, "replace", pushed, side)
    git(folder, "log", "-1")
    refused(verdict(farm))


def test_unpushed_commits_in_a_bare_repository_in_data(farm):
    folder = farm.worktree()
    (folder / "data").mkdir()
    git(farm.repo, "clone", "-q", "--bare", str(farm.repo), str(folder / "data" / "backup.git"))
    refused(verdict(farm))


def test_a_locked_worktree(farm):
    folder = farm.worktree()
    git(farm.repo, "worktree", "lock", "--reason", "do not remove", str(folder))
    refused(verdict(farm))


# --- unfinished ------------------------------------------------------------------


def test_new_commits_after_the_merge_on_the_same_branch(farm):
    """Pushed work of 30 days ago on a branch whose earlier pull request was merged; no new one yet."""
    folder = farm.worktree()
    farm.heads["agent/T-001-x"] = farm.commit(folder, "second-half.txt")
    refused(verdict(farm))


def test_a_detached_folder_of_task_19_on_a_commit_of_task_46(farm):
    farm.worktree("t-046-y", "agent/T-046-y")
    folder = farm.worktree("t-019-x", "agent/T-019-x")
    git(folder, "checkout", "-q", "--detach", farm.heads["agent/T-046-y"])
    farm.prs.append(pull(9, "OPEN", "agent/T-046-z", farm.heads["main"]))
    refused(verdict(farm, "t-019-x"))
