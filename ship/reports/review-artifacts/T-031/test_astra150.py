"""Run from PR root with python3 -m pytest -q <path-to-this-file>."""

import json
from pathlib import Path
import pytest
from scripts.test_restack_verify import (
    commit,
    evidence,
    git,
    restack,
    review,
    run_record,
    stub_gh,
    verify,
    write_file,
)

POLICY = Path("ship/critical_paths.txt").resolve()


def point(repo, mp, old, new):
    review(repo, old, 1, "astra", "PASS")
    write_file(repo, "gh-pr.json", json.dumps({"headRefOid": new, "baseRefName": "main"}))
    write_file(repo, "gh-head", new)
    stub_gh(repo, mp, [run_record(new, n, i, "success") for i, n in enumerate(("check", "yaarian"), 1)])
    return old, new


def test_changed_intermediate(tmp_path, monkeypatch):
    r = tmp_path
    old, _ = restack(r, monkeypatch)
    base = git(r, "rev-parse", old + "^")
    heads = []
    for branch, value in [("before", "a b"), ("after", "ab")]:
        git(r, "switch", "-qc", branch, base)
        commit(r, "feature/value.py", 'x = "' + value + '"\n')
        heads.append(commit(r, "feature/value.py", 'x = "done"\n'))
    git(r, "merge", "--no-ff", "-qm", "merge main", "main")
    heads = point(r, monkeypatch, heads[0], git(r, "rev-parse", "HEAD"))
    code = verify(r, monkeypatch, heads)
    info = evidence(r, heads[1])["checks"]["same_pr_content"]["inputs"]
    print(info["range_diff"])
    assert (
        info["same_patch_ids"]
        and info["same_diff_bytes"]
        and any(x in info["range_diff"] for x in (" ! ", " < ", " > "))
    )
    assert code == 1


def test_dropped_original_merge(tmp_path, monkeypatch):
    r = tmp_path
    old, new = restack(r, monkeypatch)
    reviewed = git(r, "commit-tree", old + "^{tree}", "-p", old, "-p", old + "^", "-m", "previous merge")
    assert verify(r, monkeypatch, point(r, monkeypatch, reviewed, new)) == 1


@pytest.mark.parametrize("area", ["ship", "schemas", ".github"])
def test_same_critical_area(tmp_path, monkeypatch, area):
    r = tmp_path
    heads = restack(r, monkeypatch, pr_file=area + "/one/x", base_file=area + "/two/y")
    write_file(r, "ship/critical_paths.txt", POLICY.read_text())
    review(r, heads[0], 2, "opus", "PASS")
    code = verify(r, monkeypatch, heads)
    assert evidence(r, heads[1])["checks"]["originals_valid"]["inputs"]["critical_paths"]
    assert code == 1


def test_bad_profile(tmp_path, monkeypatch):
    r = tmp_path
    heads = restack(r, monkeypatch)
    f = r / "ship/reviews/T-031.1.json"
    d = json.loads(f.read_text())
    d["reviewer"]["profile"] = None
    f.write_text(json.dumps(d))
    assert verify(r, monkeypatch, heads) == 2


@pytest.mark.parametrize("state", ["missing", "in_progress", "queued", "rerun", "extra"])
def test_ci(tmp_path, monkeypatch, state):
    heads = restack(tmp_path, monkeypatch)
    new = heads[1]
    runs = [run_record(new, "check", 1, "success")]
    if state != "missing":
        runs.append(run_record(new, "yaarian", 2, "success"))
        if state == "extra":
            runs.append(dict(run_record(new, "third", 3, "failure"), workflowDatabaseId=3))
        elif state == "rerun":
            runs[-1].update(status="in_progress", conclusion="", attempt=2)
        else:
            runs.append(dict(run_record(new, "check", 3, ""), status=state))
    stub_gh(tmp_path, monkeypatch, runs)
    assert verify(tmp_path, monkeypatch, heads) == 1


def test_octopus(tmp_path, monkeypatch):
    r = tmp_path
    old, new = restack(r, monkeypatch)
    octopus = git(
        r, "commit-tree", new + "^{tree}", "-p", old, "-p", "main", "-p", old + "^", "-m", "octopus"
    )
    assert verify(r, monkeypatch, point(r, monkeypatch, old, octopus)) == 1
    assert not evidence(r, octopus)["checks"]["clean_merge"]["passed"]


def test_conflict(tmp_path, monkeypatch):
    r = tmp_path
    old, new = restack(r, monkeypatch)
    git(r, "switch", "-qc", "conflicting", "main")
    other = commit(r, "feature/change.txt", "other\n")
    conflict = git(r, "commit-tree", new + "^{tree}", "-p", old, "-p", other, "-m", "resolved")
    assert verify(r, monkeypatch, point(r, monkeypatch, old, conflict)) == 1
    result = evidence(r, conflict)["checks"]["clean_merge"]
    assert not result["passed"] and result["inputs"]["merges"][0]["exit_code"] == 1


def test_bytes(tmp_path, monkeypatch):
    r = tmp_path
    old, _ = restack(r, monkeypatch)
    git(r, "switch", "-qc", "changed", old + "^")
    commit(r, "feature/change.txt", "re viewed\n")
    git(r, "merge", "--no-ff", "-qm", "merge main", "main")
    heads = point(r, monkeypatch, old, git(r, "rev-parse", "HEAD"))
    assert verify(r, monkeypatch, heads) == 1
    info = evidence(r, heads[1])["checks"]["same_pr_content"]["inputs"]
    assert info["same_patch_ids"] and not info["same_diff_bytes"]


def test_gh_error(tmp_path, monkeypatch):
    heads = restack(tmp_path, monkeypatch)
    write_file(tmp_path, "bin/gh", "#!/bin/sh\nexit 1\n")
    assert verify(tmp_path, monkeypatch, heads) == 2


def test_rename(tmp_path, monkeypatch):
    r = tmp_path
    old, _ = restack(r, monkeypatch)
    git(r, "switch", "-qc", "renamed", old + "^")
    git(r, "mv", "README.md", "lock-sites.ts")
    git(r, "commit", "-qm", "rename")
    from scripts.restack_verify import disjoint

    monkeypatch.chdir(r)
    info = disjoint(old + "^", "HEAD", ["feature/change.txt"])
    assert not info["passed"]
    assert set(info["inputs"]["base_paths"]) == {"README.md", "lock-sites.ts"}
