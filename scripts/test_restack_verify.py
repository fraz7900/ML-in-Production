import json
import os
import runpy
import subprocess
import sys
from pathlib import Path

import pytest
import restack_verify

VERIFIER = Path(__file__).with_name("restack_verify.py")
RULES = ["same_pr_content", "clean_merge", "disjoint_areas", "ci", "originals_valid"]
BASE_FILE = "base/change.txt"


def git(repo: Path, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=repo, check=True, capture_output=True, text=True).stdout.strip()


def write_file(repo: Path, path: str, content: str) -> None:
    file = repo / path
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(content, encoding="utf-8")


def commit(repo: Path, path: str, content: str) -> str:
    write_file(repo, path, content)
    git(repo, "add", "--", path)
    git(repo, "commit", "-qm", f"Change {path}")
    return git(repo, "rev-parse", "HEAD")


def review(repo: Path, head: str, number: int, model: str, verdict: str) -> None:
    write_file(
        repo,
        f"ship/reviews/T-031.{number}.json",
        json.dumps(
            {
                "schema": 1,
                "task": "T-031",
                "reviewed_head": head,
                "reviewer": {
                    "profile": "review-astra-codex-personal"
                    if "astra" in model
                    else "second-review-opus-test",
                    "model": model,
                },
                "verdict": verdict,
                "written_at": f"2026-12-21T00:00:{number:02}+00:00",
            }
        ),
    )


def run_record(head: str, name: str, number: int, conclusion: str) -> dict[str, object]:
    return {
        "databaseId": number,
        "workflowDatabaseId": 2 if name == "yaarian" else 1,
        "name": name,
        "workflowName": name,
        "headSha": head,
        "createdAt": f"2026-12-21T00:00:{number:02}Z",
        "conclusion": conclusion,
        "status": "completed",
    }


def stub_gh(repo: Path, monkeypatch: pytest.MonkeyPatch, runs: list[dict[str, object]]) -> None:
    write_file(repo, "gh-runs.json", json.dumps(runs))
    write_file(
        repo,
        "bin/gh",
        f"#!{sys.executable}\n"
        "import sys\n"
        "from pathlib import Path\n"
        "args = sys.argv[1:]\n"
        "assert ['--repo', 'example/project'] == args[args.index('--repo'):args.index('--repo') + 2]\n"
        "if args[:2] == ['pr', 'view']:\n"
        "    assert args[2] == '31'\n"
        "    print(Path('gh-pr.json').read_text())\n"
        "elif args[:2] == ['run', 'list']:\n"
        "    assert args[args.index('--commit') + 1] == Path('gh-head').read_text()\n"
        "    print(Path('gh-runs.json').read_text())\n"
        "else:\n"
        "    raise SystemExit(f'unexpected gh arguments: {args}')\n",
    )
    (repo / "bin/gh").chmod(0o755)
    monkeypatch.setenv("PATH", f"{repo / 'bin'}{os.pathsep}{os.environ['PATH']}")


def restack(
    repo: Path,
    monkeypatch: pytest.MonkeyPatch,
    *,
    base_file: str = BASE_FILE,
    pr_file: str = "feature/change.txt",
    base_branch: str = "main",
    amend: bool = False,
    hand_edit: bool = False,
) -> tuple[str, str]:
    git(repo, "init", "-q", "-b", "main")
    git(repo, "config", "user.name", "Test")
    git(repo, "config", "user.email", "test@example.com")
    git(repo, "config", "commit.gpgsign", "false")
    old_base = commit(repo, "README.md", "initial\n")
    if base_branch != "main":
        git(repo, "update-ref", "refs/remotes/origin/main", old_base)
        git(repo, "switch", "-qc", base_branch)
        commit(repo, "stack/parent.txt", "parent topic\n")
    git(repo, "switch", "-qc", "topic")
    old_head = commit(repo, pr_file, "reviewed\n")
    if amend:
        write_file(repo, pr_file, "amended\n")
        git(repo, "add", "--", pr_file)
        git(repo, "commit", "--amend", "--no-edit", "-q")
    git(repo, "switch", "-q", base_branch)
    new_base = commit(repo, base_file, "base moved\n")
    git(repo, "update-ref", f"refs/remotes/origin/{base_branch}", new_base)
    git(repo, "switch", "-q", "topic")
    git(repo, "merge", "--no-ff", "--no-commit", new_base)
    if hand_edit:
        write_file(repo, base_file, "hand edit\n")
        git(repo, "add", "--", base_file)
    git(repo, "commit", "-qm", "Merge base")
    if hand_edit:
        # Restore the net PR diff while leaving the two edited merge trees in history.
        git(repo, "switch", "-q", base_branch)
        new_base = commit(repo, "base/next.txt", "base moved again\n")
        git(repo, "update-ref", f"refs/remotes/origin/{base_branch}", new_base)
        git(repo, "switch", "-q", "topic")
        git(repo, "merge", "--no-ff", "--no-commit", new_base)
        write_file(repo, base_file, "base moved\n")
        git(repo, "add", "--", base_file)
        git(repo, "commit", "-qm", "Merge base again")
    new_head = git(repo, "rev-parse", "HEAD")
    if base_file != "ship/critical_paths.txt":
        write_file(repo, "ship/critical_paths.txt", "projects/yaarian/packages/shared/**\n")
    review(repo, old_head, 1, "gpt-6.3-astra", "PASS")
    write_file(repo, "gh-pr.json", json.dumps({"baseRefName": base_branch, "headRefOid": new_head}))
    write_file(repo, "gh-head", new_head)
    stub_gh(
        repo,
        monkeypatch,
        [run_record(new_head, "check", 2, "success"), run_record(new_head, "yaarian", 3, "success")],
    )
    return old_head, new_head


def verify(repo: Path, monkeypatch: pytest.MonkeyPatch, heads: tuple[str, str], *args: str) -> int:
    monkeypatch.chdir(repo)
    monkeypatch.setattr(sys, "argv", [str(VERIFIER), "31", *heads, "--repo", "example/project", *args])
    with pytest.raises(SystemExit) as result:
        runpy.run_path(str(VERIFIER), run_name="__main__")
    return int(str(result.value.code))


def evidence(repo: Path, head: str, out: str = "ship/reports/restack-verify") -> dict:
    return json.loads((repo / out / f"pr31-{head[:12]}.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("base_branch", ["main", "parent/topic"])
def test_unrelated_clean_merge(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str], base_branch: str
) -> None:
    heads = restack(tmp_path, monkeypatch, base_branch=base_branch)
    objects = sorted((tmp_path / ".git/objects").rglob("*"))

    assert verify(tmp_path, monkeypatch, heads, "--out", "evidence") == 0
    assert capsys.readouterr().out == "ELIGIBLE\n"
    checks = evidence(tmp_path, heads[1], "evidence")["checks"]
    assert list(checks) == RULES
    assert all(check["passed"] and check["inputs"] for check in checks.values())
    assert sorted((tmp_path / ".git/objects").rglob("*")) == objects


@pytest.mark.parametrize(
    "path",
    [
        "feature/base.txt",
        "projects/yaarian/services/backend/src/rooms/base.ts",
        "packages/shared/base.ts",
        "docs/lock-sites-summary.txt",
        "ship/critical_paths.txt",
    ],
)
def test_rejects_overlapping_or_protected_base_changes(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str], path: str
) -> None:
    heads = restack(tmp_path, monkeypatch, base_file=path)

    assert verify(tmp_path, monkeypatch, heads) == 1
    assert capsys.readouterr().out == "NOT_ELIGIBLE: disjoint_areas\n"
    checks = evidence(tmp_path, heads[1])["checks"]
    assert list(checks) == RULES
    assert not checks["disjoint_areas"]["passed"]


@pytest.mark.parametrize(("amend", "hand_edit", "rule"), [(True, False, RULES[0]), (False, True, RULES[1])])
def test_rejects_pr_amendment_or_hand_edited_merge(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    amend: bool,
    hand_edit: bool,
    rule: str,
) -> None:
    heads = restack(tmp_path, monkeypatch, amend=amend, hand_edit=hand_edit)

    assert verify(tmp_path, monkeypatch, heads) == 1
    checks = evidence(tmp_path, heads[1])["checks"]
    assert not checks[rule]["passed"]
    assert capsys.readouterr().out == f"NOT_ELIGIBLE: {rule}\n"


@pytest.mark.parametrize("conclusion", ["failure", "", None, "success"])
def test_uses_newest_ci_per_workflow(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    conclusion: str | None,
) -> None:
    heads = restack(tmp_path, monkeypatch)
    runs = []
    if conclusion is not None:
        runs = [
            run_record(heads[1], "yaarian", 2, "success"),
            run_record(heads[1], "check", 4, conclusion),
            run_record(heads[1], "check", 3, "failure" if conclusion == "success" else "success"),
        ]
    stub_gh(tmp_path, monkeypatch, runs)

    assert verify(tmp_path, monkeypatch, heads) == (0 if conclusion == "success" else 1)
    assert capsys.readouterr().out == ("ELIGIBLE\n" if conclusion == "success" else "NOT_ELIGIBLE: ci\n")


def test_older_fail_at_exact_head_blocks_new_pass(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    heads = restack(tmp_path, monkeypatch)
    review(tmp_path, heads[0], 2, "gpt-6.3-astra", "FAIL")
    review(tmp_path, heads[0], 3, "gpt-6.3-astra", "PASS")

    assert verify(tmp_path, monkeypatch, heads) == 1
    assert capsys.readouterr().out == "NOT_ELIGIBLE: originals_valid\n"


@pytest.mark.parametrize("opus_pass", [False, True])
def test_critical_pr_requires_opus(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str], opus_pass: bool
) -> None:
    heads = restack(tmp_path, monkeypatch, pr_file="projects/yaarian/packages/shared/change.ts")
    if opus_pass:
        review(tmp_path, heads[0], 2, "claude-opus-4-8", "PASS")
    review(tmp_path, heads[1], 3, "gpt-6.3-astra", "FAIL")

    assert verify(tmp_path, monkeypatch, heads) == (0 if opus_pass else 1)
    assert capsys.readouterr().out == ("ELIGIBLE\n" if opus_pass else "NOT_ELIGIBLE: originals_valid\n")


def test_record_refuses_without_promotion(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    heads = restack(tmp_path, monkeypatch)
    reviews = sorted((tmp_path / "ship/reviews").iterdir())

    assert verify(tmp_path, monkeypatch, heads, "--record") == 2
    output = capsys.readouterr()
    assert "promot" in (output.out + output.err).lower()
    assert sorted((tmp_path / "ship/reviews").iterdir()) == reviews


def test_invalid_commit_is_tool_error(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    heads = restack(tmp_path, monkeypatch)

    assert verify(tmp_path, monkeypatch, ("0" * 40, heads[1])) == 2


def point_at(repo: Path, monkeypatch: pytest.MonkeyPatch, old_head: str, new_head: str) -> tuple[str, str]:
    review(repo, old_head, 9, "gpt-6.3-astra", "PASS")
    write_file(repo, "gh-pr.json", json.dumps({"headRefOid": new_head, "baseRefName": "main"}))
    write_file(repo, "gh-head", new_head)
    stub_gh(
        repo,
        monkeypatch,
        [run_record(new_head, "check", 2, "success"), run_record(new_head, "yaarian", 3, "success")],
    )
    return old_head, new_head


@pytest.mark.parametrize(
    ("before", "after", "final", "same_net_diff"),
    [
        ('x = "a b"\n', 'x = "ab"\n', 'x = "done"\n', True),
        ("if x:\n    a()\nb()\n", "if x:\n    a()\n    b()\n", None, False),
        ("reviewed\n", "re viewed\n", None, False),
    ],
)
def test_equal_patch_ids_do_not_hide_byte_changes(
    tmp_path, monkeypatch, capsys, before, after, final, same_net_diff
):
    old, _ = restack(tmp_path, monkeypatch)
    heads = []
    for branch, value in [("before", before), ("after", after)]:
        git(tmp_path, "switch", "-qc", branch, f"{old}^")
        head = commit(tmp_path, "feature/value.py", value)
        heads.append(commit(tmp_path, "feature/value.py", final) if final else head)
    git(tmp_path, "merge", "--no-ff", "-qm", "merge main", "main")
    heads = point_at(tmp_path, monkeypatch, heads[0], git(tmp_path, "rev-parse", "HEAD"))

    code = verify(tmp_path, monkeypatch, heads)
    inputs = evidence(tmp_path, heads[1])["checks"]["same_pr_content"]["inputs"]
    assert inputs["same_patch_ids"]
    assert inputs["same_diff_bytes"] is same_net_diff
    assert code == 1
    assert capsys.readouterr().out == "NOT_ELIGIBLE: same_pr_content\n"


@pytest.mark.parametrize("rewrite_message", [False, True])
def test_commit_messages_are_part_of_range_diff(tmp_path, monkeypatch, capsys, rewrite_message):
    old, _ = restack(tmp_path, monkeypatch)
    git(tmp_path, "switch", "-qc", "message", old)
    git(tmp_path, "commit", "--amend", "-qm", "Subject with ! < > markers")
    reviewed = git(tmp_path, "rev-parse", "HEAD")
    if rewrite_message:
        git(tmp_path, "commit", "--amend", "-qm", "Same patch, different message")
    git(tmp_path, "merge", "--no-ff", "-qm", "merge main", "main")
    heads = point_at(tmp_path, monkeypatch, reviewed, git(tmp_path, "rev-parse", "HEAD"))

    assert verify(tmp_path, monkeypatch, heads) == int(rewrite_message)
    assert capsys.readouterr().out == ("NOT_ELIGIBLE: same_pr_content\n" if rewrite_message else "ELIGIBLE\n")


def test_reordered_commits_are_not_eligible(tmp_path, monkeypatch, capsys):
    old, _ = restack(tmp_path, monkeypatch)
    heads = []
    for branch, paths in [("before", ("a", "b")), ("after", ("b", "a"))]:
        git(tmp_path, "switch", "-qc", branch, f"{old}^")
        for path in paths:
            commit(tmp_path, f"feature/{path}", "content\n")
        heads.append(git(tmp_path, "rev-parse", "HEAD"))
    git(tmp_path, "merge", "--no-ff", "-qm", "merge main", "main")
    heads = point_at(tmp_path, monkeypatch, heads[0], git(tmp_path, "rev-parse", "HEAD"))

    assert verify(tmp_path, monkeypatch, heads) == 1
    assert capsys.readouterr().out == "NOT_ELIGIBLE: same_pr_content\n"


@pytest.mark.parametrize("preserve", [False, True])
def test_original_merge_must_remain_reachable(tmp_path, monkeypatch, capsys, preserve):
    old, new = restack(tmp_path, monkeypatch)
    reviewed = git(tmp_path, "commit-tree", f"{old}^{{tree}}", "-p", old, "-p", f"{old}^", "-m", "old merge")
    if preserve:
        git(tmp_path, "switch", "-q", "--detach", reviewed)
        git(tmp_path, "merge", "--no-ff", "-qm", "merge main", "main")
        new = git(tmp_path, "rev-parse", "HEAD")

    assert verify(tmp_path, monkeypatch, point_at(tmp_path, monkeypatch, reviewed, new)) == int(not preserve)
    assert capsys.readouterr().out == ("ELIGIBLE\n" if preserve else "NOT_ELIGIBLE: same_pr_content\n")


@pytest.mark.parametrize("area", ["ship", "schemas", ".github"])
def test_sibling_directories_in_same_critical_area_overlap(tmp_path, monkeypatch, capsys, area):
    heads = restack(tmp_path, monkeypatch, pr_file=f"{area}/one/x", base_file=f"{area}/two/y")
    write_file(tmp_path, "ship/critical_paths.txt", f"{area}/**\n")
    review(tmp_path, heads[0], 2, "opus", "PASS")

    assert verify(tmp_path, monkeypatch, heads) == 1
    assert evidence(tmp_path, heads[1])["checks"]["originals_valid"]["passed"]
    assert capsys.readouterr().out == "NOT_ELIGIBLE: disjoint_areas\n"


@pytest.mark.parametrize(
    "base_file",
    [
        ".github/workflows/yaarian.yml",
        "scripts/check_ship.py",
        "schemas/x.json",
    ],
)
def test_unrelated_critical_globs_are_disjoint(tmp_path, monkeypatch, capsys, base_file):
    heads = restack(tmp_path, monkeypatch, pr_file="projects/yaarian/apps/mobile/x.ts", base_file=base_file)
    write_file(tmp_path, "ship/critical_paths.txt", "schemas/**\n.github/**\nscripts/check*.py\n")

    assert verify(tmp_path, monkeypatch, heads) == 0
    assert capsys.readouterr().out == "ELIGIBLE\n"


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("reviewer", {"profile": None}),
        ("reviewer", {"profile": 1}),
        ("reviewer", {}),
        ("reviewed_head", None),
        ("verdict", []),
        ("verdict", "unknown"),
        ("written_at", "2026-12-21"),
        ("gate", False),
    ],
)
def test_malformed_reviews_are_tool_errors(tmp_path, monkeypatch, capsys, field, value):
    heads = restack(tmp_path, monkeypatch)
    path = tmp_path / "ship/reviews/T-031.1.json"
    record = json.loads(path.read_text())
    write_file(tmp_path, "ship/reviews/T-031.7.json", json.dumps({**record, field: value}))

    assert verify(tmp_path, monkeypatch, heads) == 2
    output = capsys.readouterr()
    assert output.out.startswith("NOT_ELIGIBLE: tool error")
    assert len(output.out.splitlines()) == 1
    assert not output.err


def test_unexpected_exception_is_tool_error(tmp_path, monkeypatch, capsys):
    heads = restack(tmp_path, monkeypatch)

    def crash(*args, **kwargs):
        raise RuntimeError("unexpected\nerror")

    monkeypatch.setattr(subprocess, "run", crash)
    assert verify(tmp_path, monkeypatch, heads) == 2
    assert capsys.readouterr().out == "NOT_ELIGIBLE: tool error (unexpected error)\n"


@pytest.mark.parametrize(
    ("verdict", "gate", "expected"),
    [("PASS", None, 0), ("PASS", "FAIL", 1), ("FAIL", "PASS", 1), ("INCONCLUSIVE", "PASS", 1)],
)
def test_review_verdict_and_gate(tmp_path, monkeypatch, capsys, verdict, gate, expected):
    heads = restack(tmp_path, monkeypatch)
    path = tmp_path / "ship/reviews/T-031.1.json"
    record = json.loads(path.read_text())
    path.write_text(json.dumps({**record, "verdict": verdict, "gate": gate}))

    assert verify(tmp_path, monkeypatch, heads) == expected
    assert capsys.readouterr().out == ("NOT_ELIGIBLE: originals_valid\n" if expected else "ELIGIBLE\n")
    assert (
        evidence(tmp_path, heads[1])["checks"]["originals_valid"]["inputs"]["matching_records"][0]["gate"]
        == gate
    )


@pytest.mark.parametrize(
    "state", ["missing", "in_progress", "queued", "rerun", "extra", "status_without_completion"]
)
def test_ci_requires_all_workflows_to_be_completed(tmp_path, monkeypatch, capsys, state):
    heads = restack(tmp_path, monkeypatch)
    new = heads[1]
    runs = [run_record(new, "check", 1, "success")]
    if state != "missing":
        runs.append(run_record(new, "yaarian", 2, "success"))
        if state == "extra":
            runs.append(dict(run_record(new, "third", 3, "failure"), workflowDatabaseId=3))
        elif state == "rerun":
            runs.append(dict(run_record(new, "yaarian", 3, ""), status="in_progress"))
        elif state == "status_without_completion":
            # Deliberately contradictory to isolate the status check from conclusion.
            runs.append(dict(run_record(new, "check", 3, "success"), status="in_progress"))
        else:
            runs.append(dict(run_record(new, "check", 3, ""), status=state))
    stub_gh(tmp_path, monkeypatch, runs)

    assert verify(tmp_path, monkeypatch, heads) == 1
    assert capsys.readouterr().out == "NOT_ELIGIBLE: ci\n"


def test_merge_free_rebase_fails_clean_merge(tmp_path, monkeypatch, capsys):
    old, _ = restack(tmp_path, monkeypatch)
    git(tmp_path, "switch", "-q", "--detach", "refs/remotes/origin/main")
    git(tmp_path, "cherry-pick", old)
    heads = point_at(tmp_path, monkeypatch, old, git(tmp_path, "rev-parse", "HEAD"))

    assert verify(tmp_path, monkeypatch, heads) == 1
    assert capsys.readouterr().out == "NOT_ELIGIBLE: clean_merge\n"


@pytest.mark.parametrize("kind", ["octopus", "conflict", "conflict_tree", "extra_edit"])
def test_merge_shape_and_recomputed_tree(tmp_path, monkeypatch, kind):
    old, new = restack(tmp_path, monkeypatch)
    tree = f"{new}^{{tree}}"
    parents = ["-p", old, "-p", "main"]
    if kind == "octopus":
        parents += ["-p", f"{old}^"]
    elif kind.startswith("conflict"):
        git(tmp_path, "switch", "-qc", "conflicting", "main")
        other = commit(tmp_path, "feature/change.txt", "other\n")
        parents[-1] = other
        if kind == "conflict_tree":
            result = subprocess.run(
                ["git", "merge-tree", "--write-tree", old, other],
                cwd=tmp_path,
                capture_output=True,
                text=True,
            )
            assert result.returncode == 1
            tree = result.stdout.splitlines()[0]
    else:
        git(tmp_path, "switch", "-q", "--detach", new)
        edited = commit(tmp_path, BASE_FILE, "extra edit\n")
        tree = f"{edited}^{{tree}}"
    merge = git(tmp_path, "commit-tree", tree, *parents, "-m", kind)

    assert verify(tmp_path, monkeypatch, point_at(tmp_path, monkeypatch, old, merge)) == 1
    checks = evidence(tmp_path, merge)["checks"]
    clean = checks["clean_merge"]
    assert not clean["passed"]
    merge_info = clean["inputs"]["merges"][0]
    if kind.startswith("conflict"):
        assert merge_info["exit_code"] == 1
    if kind == "conflict_tree":
        assert merge_info["tree"] == merge_info["automatic_tree"]
    if kind == "extra_edit":
        content = checks["same_pr_content"]
        assert content["inputs"]["same_patch_ids"] and not content["inputs"]["same_diff_bytes"]
        assert not content["passed"]


def test_clean_merge_requires_forward_base_movement(tmp_path, monkeypatch):
    old, new = restack(tmp_path, monkeypatch)
    base = git(tmp_path, "rev-parse", "main")
    monkeypatch.chdir(tmp_path)

    result = restack_verify.clean_merges(
        [new], tmp_path, base, base, old_head=old, new_head=new, base_tip=base
    )

    assert result["inputs"]["merges"][0]["matches"]
    assert not result["passed"]


def test_patch_id_check_is_independent(tmp_path, monkeypatch):
    old, new = restack(tmp_path, monkeypatch)
    old_base = git(tmp_path, "rev-parse", f"{old}^")
    new_base = git(tmp_path, "rev-parse", "main")
    monkeypatch.chdir(tmp_path)
    run_git = restack_verify.git
    patch_ids = iter([b"a 000\n", b"b 000\n"])

    def different_patch_ids(*args, **kwargs):
        return next(patch_ids) if args[0] == "patch-id" else run_git(*args, **kwargs)

    monkeypatch.setattr(restack_verify, "git", different_patch_ids)

    content = restack_verify.same_content(f"{old_base}..{old}", f"{new_base}..{new}", [new])

    assert content["inputs"]["same_diff_bytes"]
    assert not content["inputs"]["same_patch_ids"]
    assert not content["passed"]


def test_rename_checks_both_base_paths(tmp_path, monkeypatch):
    old, _ = restack(tmp_path, monkeypatch)
    git(tmp_path, "switch", "-qc", "renamed", f"{old}^")
    git(tmp_path, "mv", "README.md", "lock-sites.ts")
    git(tmp_path, "commit", "-qm", "rename")
    monkeypatch.chdir(tmp_path)

    result = restack_verify.disjoint(
        f"{old}^", "HEAD", ["feature/change.txt"], restack_verify.critical_globs()
    )

    assert not result["passed"]
    assert set(result["inputs"]["base_paths"]) == {"README.md", "lock-sites.ts"}


def test_gh_error_is_tool_error(tmp_path, monkeypatch):
    heads = restack(tmp_path, monkeypatch)
    write_file(tmp_path, "bin/gh", "#!/bin/sh\nexit 1\n")

    assert verify(tmp_path, monkeypatch, heads) == 2


@pytest.mark.parametrize(
    ("case", "issue"),
    [
        ("rebase_empty", "redundant merge"),
        ("reverse", "first parent does not descend"),
        ("side", "second parent is outside"),
    ],
)
def test_added_merge_must_advance_the_reviewed_branch(tmp_path, monkeypatch, capsys, case, issue):
    old, new = restack(tmp_path, monkeypatch)

    def merge(tree, first, second):
        return git(tmp_path, "commit-tree", f"{tree}^{{tree}}", "-p", first, "-p", second, "-m", case)

    if case == "rebase_empty":
        git(tmp_path, "switch", "--detach", "main")
        git(tmp_path, "cherry-pick", old)
        new = merge("HEAD", "HEAD", "main")
        assert git(tmp_path, "rev-parse", f"{new}^{{tree}}") == git(
            tmp_path, "rev-parse", f"{new}^1^{{tree}}"
        )
    elif case == "reverse":
        new = merge(new, "main", old)
    else:
        side = merge("main", "main", f"{old}^")
        new = merge(new, old, side)

    assert verify(tmp_path, monkeypatch, point_at(tmp_path, monkeypatch, old, new)) == 1
    assert capsys.readouterr().out == "NOT_ELIGIBLE: clean_merge\n"
    inputs = evidence(tmp_path, new)["checks"]["clean_merge"]["inputs"]
    assert inputs["reviewed_head_preserved"] is (case != "rebase_empty")
    merge_info = next(entry for entry in inputs["merges"] if entry["commit"] == new)
    assert merge_info["matches"]
    assert any(reason.startswith(issue) for reason in merge_info["history_issues"])


def test_redundant_merge_after_valid_merge_is_ineligible(tmp_path, monkeypatch, capsys):
    old, clean = restack(tmp_path, monkeypatch)
    new = git(
        tmp_path, "commit-tree", f"{clean}^{{tree}}", "-p", clean, "-p", "main", "-m", "Merge main again"
    )

    assert verify(tmp_path, monkeypatch, point_at(tmp_path, monkeypatch, old, new)) == 1
    assert capsys.readouterr().out == "NOT_ELIGIBLE: clean_merge\n"


@pytest.mark.parametrize(
    ("pr_file", "base_file", "expected"),
    [
        ("feature/change.txt", "feature/sub/x.txt", 1),
        ("projects/yaarian/apps/mobile/x.ts", "projects/yaarian/package-lock.json", 1),
        ("feature/change.txt", "feature-other/sub/x.txt", 0),
        ("feature/change.txt", "README.md", 0),
    ],
)
def test_directory_overlap_respects_ancestry(tmp_path, monkeypatch, capsys, pr_file, base_file, expected):
    heads = restack(tmp_path, monkeypatch, pr_file=pr_file, base_file=base_file)

    assert verify(tmp_path, monkeypatch, heads) == expected
    assert capsys.readouterr().out == ("NOT_ELIGIBLE: disjoint_areas\n" if expected else "ELIGIBLE\n")


def test_pass_verdict_with_inconclusive_gate_blocks(tmp_path, monkeypatch, capsys):
    heads = restack(tmp_path, monkeypatch)
    path = tmp_path / "ship/reviews/T-031.1.json"
    path.write_text(json.dumps({**json.loads(path.read_text()), "gate": "INCONCLUSIVE"}))

    assert verify(tmp_path, monkeypatch, heads) == 1
    assert capsys.readouterr().out == "NOT_ELIGIBLE: originals_valid\n"
