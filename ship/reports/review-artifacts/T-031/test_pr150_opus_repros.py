"""Opus round-1 reproductions for PR #150 (T-031), head 7c64d90.

Copy next to scripts/test_restack_verify.py and run:
    python3 -m pytest -q scripts/test_pr150_opus_repros.py

Expected at 7c64d90: F-T-031-121/123/124/125 tests PASS (they pin existing behaviour that no
current test covers; each kills a surviving mutant). F-T-031-122 and F-T-031-126 FAIL (they are the defects).
"""

import json
import subprocess
from pathlib import Path

import pytest
from test_restack_verify import BASE_FILE, git, restack, run_record, stub_gh, verify, write_file


def test_f121_whitespace_only_amend_is_not_eligible(tmp_path: Path, monkeypatch, capsys) -> None:
    """git patch-id ignores whitespace, so only the byte diff catches a Python re-indent (mutant r1_no_diff)."""
    git_init = restack  # build the normal fixture first, then replace old_head with an indented twin
    heads = git_init(tmp_path, monkeypatch, pr_file="feature/f.py")
    old_head, new_head = heads
    # Reviewed commit: b() outside the if. Restacked commit: b() inside the if. Same patch-id.
    git(tmp_path, "switch", "-q", "--detach", f"{old_head}^")
    write_file(tmp_path, "feature/f.py", "if x:\n    a()\nb()\n")
    git(tmp_path, "add", "--", "feature/f.py")
    git(tmp_path, "commit", "-qm", "reviewed")
    reviewed = git(tmp_path, "rev-parse", "HEAD")
    git(tmp_path, "switch", "-q", "--detach", f"{old_head}^")
    write_file(tmp_path, "feature/f.py", "if x:\n    a()\n    b()\n")
    git(tmp_path, "add", "--", "feature/f.py")
    git(tmp_path, "commit", "-qm", "reindented")
    git(tmp_path, "merge", "-q", "--no-ff", "-m", "Merge base", "refs/remotes/origin/main")
    restacked = git(tmp_path, "rev-parse", "HEAD")
    show = lambda c: git(tmp_path, "show", "--format=", c)  # noqa: E731
    pid = lambda c: subprocess.run(  # noqa: E731
        ["git", "patch-id", "--stable"], input=show(c) + "\n", cwd=tmp_path, capture_output=True, text=True
    ).stdout.split()[0]
    assert pid(reviewed) == pid(f"{restacked}^1")
    write_file(tmp_path, "gh-pr.json", json.dumps({"baseRefName": "main", "headRefOid": restacked}))
    write_file(tmp_path, "gh-head", restacked)
    stub_gh(tmp_path, monkeypatch, [run_record(restacked, "check", 2, "success"), run_record(restacked, "yaarian", 3, "success")])
    from test_restack_verify import review

    review(tmp_path, reviewed, 9, "gpt-6.3-astra", "PASS")

    assert verify(tmp_path, monkeypatch, (reviewed, restacked)) == 1
    assert capsys.readouterr().out == "NOT_ELIGIBLE: same_pr_content\n"


def test_f122_unexpected_ledger_shape_is_tool_error_not_exit_1(tmp_path: Path, monkeypatch, capsys) -> None:
    """Spec: a tool error exits 2. reviewer.profile = null raises AttributeError, which main() does not catch."""
    heads = restack(tmp_path, monkeypatch)
    write_file(
        tmp_path,
        "ship/reviews/T-031.7.json",
        json.dumps({"reviewed_head": heads[0], "reviewer": {"profile": None}, "verdict": "PASS",
                    "written_at": "2026-12-21T00:00:07+00:00"}),
    )

    assert verify(tmp_path, monkeypatch, heads) == 2


def test_f123_merge_free_rebase_is_not_eligible(tmp_path: Path, monkeypatch, capsys) -> None:
    """A rebase adds no merge; rule 2 must fail on an empty merge list (mutant r2_no_results)."""
    heads = restack(tmp_path, monkeypatch)
    git(tmp_path, "switch", "-q", "--detach", "refs/remotes/origin/main")
    git(tmp_path, "cherry-pick", heads[0])
    rebased = git(tmp_path, "rev-parse", "HEAD")
    write_file(tmp_path, "gh-pr.json", json.dumps({"baseRefName": "main", "headRefOid": rebased}))
    write_file(tmp_path, "gh-head", rebased)
    stub_gh(tmp_path, monkeypatch, [run_record(rebased, "check", 2, "success"), run_record(rebased, "yaarian", 3, "success")])

    assert verify(tmp_path, monkeypatch, (heads[0], rebased)) == 1
    assert capsys.readouterr().out == "NOT_ELIGIBLE: clean_merge\n"


def test_f124_pending_newest_run_is_not_eligible(tmp_path: Path, monkeypatch, capsys) -> None:
    """Real gh output for an in-progress run: status in_progress, conclusion ''. Older success must not count."""
    heads = restack(tmp_path, monkeypatch)
    pending = run_record(heads[1], "yaarian", 5, "")
    pending["status"] = "in_progress"
    stub_gh(tmp_path, monkeypatch, [run_record(heads[1], "check", 2, "success"),
                                    run_record(heads[1], "yaarian", 3, "success"), pending])

    assert verify(tmp_path, monkeypatch, heads) == 1
    assert capsys.readouterr().out == "NOT_ELIGIBLE: ci\n"


def test_f125_gate_mismatch_blocks(tmp_path: Path, monkeypatch, capsys) -> None:
    """Newest Astra record verdict PASS but computed gate FAIL must block (mutant r5_no_gate)."""
    heads = restack(tmp_path, monkeypatch)
    path = tmp_path / "ship/reviews/T-031.1.json"
    record = json.loads(path.read_text())
    path.write_text(json.dumps({**record, "gate": None}))

    assert verify(tmp_path, monkeypatch, heads) == 1
    assert capsys.readouterr().out == "NOT_ELIGIBLE: originals_valid\n"


@pytest.mark.parametrize("path", [".github/workflows/yaarian.yml", "scripts/check_ship.py", "schemas/x.json"])
def test_f126_base_move_in_other_critical_glob_is_not_eligible(tmp_path: Path, monkeypatch, capsys, path) -> None:
    """Brief: rule 3 must cover every critical glob. These globs are in ship/critical_paths.txt but are not
    checked, so a base move that rewrites CI itself is ELIGIBLE. Fails at 7c64d90 (spec-text question, see JSON)."""
    heads = restack(tmp_path, monkeypatch, base_file=path)
    write_file(tmp_path, "ship/critical_paths.txt", "schemas/**\n.github/**\nscripts/check*.py\n")

    assert verify(tmp_path, monkeypatch, heads) == 1
    assert BASE_FILE  # keep import used
