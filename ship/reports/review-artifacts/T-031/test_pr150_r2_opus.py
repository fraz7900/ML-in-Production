"""Opus round-2 attacks on PR #150 (T-031) at b070f2e.

Run from the worktree root:
    PYTHONPATH=scripts python3 -m pytest -q -p no:cacheprovider <this file>
"""

import json
from pathlib import Path

import pytest
from test_restack_verify import git, restack, run_record, stub_gh, verify, write_file


def point_pr_at(repo: Path, monkeypatch, head: str) -> None:
    write_file(repo, "gh-pr.json", json.dumps({"baseRefName": "main", "headRefOid": head}))
    write_file(repo, "gh-head", head)
    stub_gh(repo, monkeypatch, [run_record(head, "check", 2, "success"), run_record(head, "yaarian", 3, "success")])


def test_merge_with_non_main_second_parent(tmp_path: Path, monkeypatch, capsys) -> None:
    """The restack merges a side branch (main + one extra commit) instead of main itself."""
    old_head, new_head = restack(tmp_path, monkeypatch)
    git(tmp_path, "switch", "-qc", "side", "refs/remotes/origin/main")
    write_file(tmp_path, "other/evil.txt", "smuggled\n")
    git(tmp_path, "add", "--", "other/evil.txt")
    git(tmp_path, "commit", "-qm", "side change")
    git(tmp_path, "switch", "-q", "--detach", old_head)
    git(tmp_path, "merge", "-q", "--no-ff", "-m", "Merge side", "side")
    head = git(tmp_path, "rev-parse", "HEAD")
    point_pr_at(tmp_path, monkeypatch, head)

    assert verify(tmp_path, monkeypatch, (old_head, head)) == 1
    assert capsys.readouterr().out == "NOT_ELIGIBLE: same_pr_content\n"


def test_cherry_picked_duplicate_on_main(tmp_path: Path, monkeypatch, capsys) -> None:
    """Main already contains a cherry-pick of the PR commit; the merge is clean but the PR diff vanishes."""
    old_head, _ = restack(tmp_path, monkeypatch)
    git(tmp_path, "switch", "-q", "main")
    git(tmp_path, "cherry-pick", old_head)
    git(tmp_path, "update-ref", "refs/remotes/origin/main", "HEAD")
    git(tmp_path, "switch", "-q", "--detach", old_head)
    git(tmp_path, "merge", "-q", "--no-ff", "-m", "Merge main", "refs/remotes/origin/main")
    head = git(tmp_path, "rev-parse", "HEAD")
    point_pr_at(tmp_path, monkeypatch, head)

    assert verify(tmp_path, monkeypatch, (old_head, head)) == 1
    assert capsys.readouterr().out == "NOT_ELIGIBLE: same_pr_content\n"


def test_ours_merge_drops_base_change(tmp_path: Path, monkeypatch, capsys) -> None:
    """An 'empty' merge (-s ours) keeps the PR tree and drops the base change."""
    old_head, _ = restack(tmp_path, monkeypatch)
    git(tmp_path, "switch", "-q", "--detach", old_head)
    git(tmp_path, "merge", "-q", "-s", "ours", "-m", "Merge main", "refs/remotes/origin/main")
    head = git(tmp_path, "rev-parse", "HEAD")
    point_pr_at(tmp_path, monkeypatch, head)

    assert verify(tmp_path, monkeypatch, (old_head, head)) == 1
    assert capsys.readouterr().out.startswith("NOT_ELIGIBLE: ")


def test_nested_evil_merge_in_non_main_second_parent(tmp_path: Path, monkeypatch, capsys) -> None:
    """Second parent is a side merge of main with a hand edit; it has no non-merge commit of its own."""
    old_head, _ = restack(tmp_path, monkeypatch)
    git(tmp_path, "switch", "-q", "--detach", f"{old_head}^")
    git(tmp_path, "merge", "-q", "--no-ff", "--no-commit", "refs/remotes/origin/main")
    write_file(tmp_path, "other/evil.txt", "smuggled\n")
    git(tmp_path, "add", "--", "other/evil.txt")
    git(tmp_path, "commit", "-qm", "Side merge")
    side = git(tmp_path, "rev-parse", "HEAD")
    git(tmp_path, "switch", "-q", "--detach", old_head)
    git(tmp_path, "merge", "-q", "--no-ff", "-m", "Merge side", side)
    head = git(tmp_path, "rev-parse", "HEAD")
    point_pr_at(tmp_path, monkeypatch, head)

    assert verify(tmp_path, monkeypatch, (old_head, head)) == 1
    assert capsys.readouterr().out.startswith("NOT_ELIGIBLE: ")


@pytest.mark.parametrize("base_file", ["feature/sub/x.txt"])
def test_descendant_or_ancestor_directory_is_now_disjoint(tmp_path: Path, monkeypatch, capsys, base_file) -> None:
    """F-T-031-161: at 7c64d90 a base move in feature/sub/ (or the PR's ancestor directory) was NOT_ELIGIBLE;
    at b070f2e it is ELIGIBLE. 126 asked only to record the broad match, not to narrow it."""
    heads = restack(tmp_path, monkeypatch, base_file=base_file)

    assert verify(tmp_path, monkeypatch, heads) == 0
    assert capsys.readouterr().out == "ELIGIBLE\n"


def test_f162_pass_verdict_with_inconclusive_gate_blocks(tmp_path: Path, monkeypatch, capsys) -> None:
    """D-204: the gate may be PASS or null. A PASS verdict with gate INCONCLUSIVE must block.
    No suite test pins this; the mutant 'gate in (PASS, None) -> True' survives all 61 tests."""
    heads = restack(tmp_path, monkeypatch)
    path = tmp_path / "ship/reviews/T-031.1.json"
    path.write_text(json.dumps({**json.loads(path.read_text()), "gate": "INCONCLUSIVE"}))

    assert verify(tmp_path, monkeypatch, heads) == 1
    assert capsys.readouterr().out == "NOT_ELIGIBLE: originals_valid\n"
