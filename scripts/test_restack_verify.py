import json
import os
import runpy
import subprocess
import sys
from pathlib import Path

import pytest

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
