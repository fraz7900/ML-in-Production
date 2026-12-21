"""D-208 Opus delta repros. From PR root: PYTHONPATH=scripts python3 -m pytest -p no:cacheprovider -q <this file>."""
from pathlib import Path

from test_restack_verify import commit, evidence, git, point_at, restack, verify


def test_single_merge_main_unrelated_file_still_eligible(tmp_path: Path, monkeypatch, capsys) -> None:
    heads = restack(tmp_path, monkeypatch)
    assert verify(tmp_path, monkeypatch, heads) == 0
    assert capsys.readouterr().out == "ELIGIBLE\n"
    inputs = evidence(tmp_path, heads[1])["checks"]["clean_merge"]["inputs"]
    assert inputs["reviewed_head_preserved"] is True
    assert inputs["merges"][0]["history_issues"] == []


def test_two_sequential_main_merges_still_eligible(tmp_path: Path, monkeypatch, capsys) -> None:
    old, _ = restack(tmp_path, monkeypatch)
    git(tmp_path, "switch", "-q", "main")
    tip = commit(tmp_path, "base/second.txt", "moved again\n")
    git(tmp_path, "update-ref", "refs/remotes/origin/main", tip)
    git(tmp_path, "switch", "-q", "topic")
    git(tmp_path, "merge", "--no-ff", "-q", "-m", "Merge base again", tip)
    new = git(tmp_path, "rev-parse", "HEAD")
    assert verify(tmp_path, monkeypatch, point_at(tmp_path, monkeypatch, old, new)) == 0
    assert capsys.readouterr().out == "ELIGIBLE\n"


def test_valid_merge_then_side_branch_merge_is_not_eligible(tmp_path: Path, monkeypatch, capsys) -> None:
    old, _ = restack(tmp_path, monkeypatch)
    git(tmp_path, "switch", "-q", "--detach", "main")
    side = commit(tmp_path, "elsewhere/x.txt", "off-main\n")
    git(tmp_path, "switch", "-q", "topic")
    git(tmp_path, "merge", "--no-ff", "-q", "-m", "Merge side", side)
    new = git(tmp_path, "rev-parse", "HEAD")
    assert verify(tmp_path, monkeypatch, point_at(tmp_path, monkeypatch, old, new)) == 1
    assert capsys.readouterr().out.startswith("NOT_ELIGIBLE: ")


def test_extra_commit_between_reviewed_head_and_merge_is_not_eligible(tmp_path: Path, monkeypatch, capsys) -> None:
    old, _ = restack(tmp_path, monkeypatch)
    git(tmp_path, "switch", "-q", "--detach", old)
    commit(tmp_path, "feature/extra.txt", "unreviewed\n")
    git(tmp_path, "merge", "--no-ff", "-q", "-m", "Merge base", "main")
    new = git(tmp_path, "rev-parse", "HEAD")
    assert verify(tmp_path, monkeypatch, point_at(tmp_path, monkeypatch, old, new)) == 1
    assert capsys.readouterr().out.startswith("NOT_ELIGIBLE: ")


def test_rebased_then_merged_main_again_is_not_eligible(tmp_path: Path, monkeypatch, capsys) -> None:
    """Rebase onto main, then a real (non-empty) merge of a later main commit: old_head is not preserved."""
    old, _ = restack(tmp_path, monkeypatch)
    git(tmp_path, "switch", "-q", "--detach", "main~1")
    monkeypatch.setenv("GIT_COMMITTER_DATE", "2001-01-01T00:00:00+0000")
    git(tmp_path, "cherry-pick", old)
    monkeypatch.delenv("GIT_COMMITTER_DATE")
    rebased = git(tmp_path, "rev-parse", "HEAD")
    assert rebased != old
    git(tmp_path, "merge", "--no-ff", "-q", "-m", "Merge base", "main")
    new = git(tmp_path, "rev-parse", "HEAD")
    assert verify(tmp_path, monkeypatch, point_at(tmp_path, monkeypatch, old, new)) == 1
    assert capsys.readouterr().out == "NOT_ELIGIBLE: clean_merge\n"
