import json
import subprocess
import sys
from pathlib import Path

import pytest

CHECKER = Path(__file__).with_name("check_reviews.py").resolve()
POLICY = CHECKER.parent.parent / "ship" / "critical_paths.txt"
BRANCH = "agent/T-007-review-gate"
REPORT = "ship/reports/T-007.json"
REVIEW = "ship/reviews/T-007.1.json"
CLAUDE = "claude-default/claude-sonnet-5-5"
CODEX = "Codex-Academic/GPT-6.2-Sol"
ASTRA = "GPT-6.3-Astra"
OPUS = "Claude Opus 5.5"
EARLY = "2026-12-16T12:00:00+00:00"
LATE = "2026-12-16T08:00:00-05:00"
LATEST = "2026-12-16T14:00:00+00:00"


def git(repo: Path, *args: str) -> str:
    result = subprocess.run(
        ["git", "-c", "user.name=Review Tester", "-c", "user.email=review@example.com", *args],
        cwd=repo,
        check=True,
        text=True,
        capture_output=True,
    )
    return result.stdout.strip()


def commit_files(repo: Path, files: dict[str, str | None]) -> str:
    for path, content in files.items():
        file = repo / path
        if content is None:
            file.unlink()
        else:
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(content, encoding="utf-8")
    git(repo, "add", "-A")
    git(repo, "commit", "-m", "Test fixture update")
    return git(repo, "rev-parse", "HEAD")


def commit_base(repo: Path, files: dict[str, str | None]) -> str:
    git(repo, "switch", "main")
    head = commit_files(repo, files)
    git(repo, "switch", BRANCH)
    return head


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    git(tmp_path, "init", "-b", "main")
    commit_files(
        tmp_path,
        {
            "ship/critical_paths.txt": POLICY.read_text(encoding="utf-8"),
            "splits.py": "# initial\n",
            REPORT: json.dumps({"agent": {"provider": CLAUDE}}),
        },
    )
    git(tmp_path, "switch", "-c", BRANCH)
    return tmp_path


def review_record(
    repo: Path,
    head: str,
    *,
    model: str = ASTRA,
    verdict: str = "PASS",
    written_at: str = EARLY,
) -> dict[str, object]:
    return {
        "schema": 1,
        "task": "T-007",
        "verdict": verdict,
        "reviewed_head": head,
        "base": git(repo, "merge-base", "main", head),
        "reviewer": {"profile": "review-test", "model": model, "agent_id": None},
        "critical_files": ["splits.py"],
        "findings": None,
        "written_at": written_at,
    }


def pass_review(repo: Path) -> str:
    head = commit_files(repo, {"splits.py": "# reviewed\n"})
    commit_base(repo, {REVIEW: json.dumps(review_record(repo, head))})
    return head


def gate(repo: Path, code: int, *messages: str, branch: str = BRANCH, base: str = "main") -> str:
    result = subprocess.run(
        [
            sys.executable,
            str(CHECKER),
            "--repo",
            str(repo),
            "--base",
            base,
            "--head",
            "HEAD",
            "--branch",
            branch,
        ],
        text=True,
        capture_output=True,
    )
    output = result.stdout + result.stderr
    assert result.returncode == code, output
    for message in messages:
        assert message in output
    return output


def test_no_critical_change(repo: Path) -> None:
    commit_files(repo, {"notes.txt": "notes"})
    gate(repo, 0, "no critical changes", branch="feature/notes")


def test_non_agent_branch_fails(repo: Path) -> None:
    commit_files(repo, {"splits.py": "# changed\n"})
    gate(repo, 1, "critical changes need an agent task branch and review records", branch="feature/x")


def test_missing_reviews_fail(repo: Path) -> None:
    commit_files(repo, {"splits.py": "# changed\n"})
    gate(repo, 1, "need a PASS review record for T-007 on main")


def test_qualifying_pass(repo: Path) -> None:
    pass_review(repo)
    gate(repo, 0, REVIEW, "qualifies", "review gate passed for T-007")


def test_critical_change_after_review_fails(repo: Path) -> None:
    pass_review(repo)
    commit_files(repo, {"splits.py": "# newer\n"})
    gate(repo, 1, "critical files changed after reviewed_head")


def test_noncritical_change_after_review_passes(repo: Path) -> None:
    pass_review(repo)
    commit_files(repo, {"notes.txt": "later notes"})
    gate(repo, 0, "review gate passed for T-007")


@pytest.mark.parametrize(
    ("verdict", "timestamp"),
    [("FAIL", LATE), ("INCONCLUSIVE", EARLY)],
)
def test_negative_review_at_or_after_pass_fails(repo: Path, verdict: str, timestamp: str) -> None:
    head = pass_review(repo)
    negative = review_record(repo, head, verdict=verdict, written_at=timestamp)
    commit_base(repo, {"ship/reviews/T-007.2.json": json.dumps(negative)})
    gate(repo, 1, f"overall {verdict}", "newer than or equal to the newest qualifying PASS")


def test_older_negative_review_does_not_block_pass(repo: Path) -> None:
    head = commit_files(repo, {"splits.py": "# reviewed\n"})
    negative = review_record(repo, head, verdict="FAIL")
    passed = review_record(repo, head, written_at=LATE)
    commit_base(repo, {REVIEW: json.dumps(negative), "ship/reviews/T-007.2.json": json.dumps(passed)})
    gate(repo, 0, "review gate passed for T-007")


def test_another_tasks_record_is_ignored(repo: Path) -> None:
    pass_review(repo)
    commit_base(repo, {"ship/reviews/T-008.1.json": "invalid JSON"})
    assert "T-008" not in gate(repo, 0, "review gate passed for T-007")


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("schema", True),
        ("task", "T-008"),
        ("verdict", "UNKNOWN"),
        ("reviewed_head", "short"),
        ("base", "x" * 40),
        ("reviewer", {"profile": "test", "model": 1, "agent_id": None}),
        ("written_at", "2026-12-16T12:00:00"),
        ("critical_files", [1]),
        ("findings", []),
    ],
)
def test_invalid_record_fails_even_with_another_pass(repo: Path, field: str, value: object) -> None:
    head = pass_review(repo)
    invalid = review_record(repo, head)
    invalid[field] = value
    path = "ship/reviews/T-007.2.json"
    commit_base(repo, {path: json.dumps(invalid)})
    gate(repo, 1, path, field)


@pytest.mark.parametrize("provider", [CODEX, "vendor/SOL", "CODEX/model"])
def test_codex_or_sol_requires_opus_pass(repo: Path, provider: str) -> None:
    head = pass_review(repo)
    commit_base(repo, {REPORT: json.dumps({"agent": {"provider": provider}})})
    gate(repo, 1, "need an Opus PASS for T-007", provider)
    commit_base(repo, {"ship/reviews/T-007.2.json": json.dumps(review_record(repo, head, model=OPUS))})
    gate(repo, 0, "review gate passed for T-007")


@pytest.mark.parametrize("report", [None, "{}", '{"agent": {"provider": null}}'])
def test_missing_report_or_provider_requires_both(repo: Path, report: str | None) -> None:
    head = commit_files(repo, {"splits.py": "# reviewed\n"})
    commit_base(repo, {REPORT: report})
    gate(repo, 1, "need a PASS review record", "need an Opus PASS", "provider is unknown")
    commit_base(repo, {REVIEW: json.dumps(review_record(repo, head))})
    gate(repo, 1, "need an Opus PASS", "provider is unknown")
    commit_base(repo, {"ship/reviews/T-007.2.json": json.dumps(review_record(repo, head, model=OPUS))})
    gate(repo, 0, "review gate passed for T-007")


def test_opus_fail_blocks_even_with_newer_astra_pass(repo: Path) -> None:
    head = commit_files(repo, {"splits.py": "# reviewed\n"})
    commit_base(
        repo,
        {
            REPORT: json.dumps({"agent": {"provider": CODEX}}),
            REVIEW: json.dumps(review_record(repo, head, model=OPUS)),
            "ship/reviews/T-007.2.json": json.dumps(
                review_record(repo, head, model=OPUS, verdict="FAIL", written_at=LATE)
            ),
            "ship/reviews/T-007.3.json": json.dumps(review_record(repo, head, written_at=LATEST)),
        },
    )
    output = gate(repo, 1, "Opus FAIL", "newer than or equal to the newest qualifying PASS")
    assert "overall FAIL" not in output


@pytest.mark.parametrize("modify", [False, True])
def test_pr_cannot_add_or_modify_reviews(repo: Path, modify: bool) -> None:
    if modify:
        head = pass_review(repo)
        git(repo, "merge", "--no-edit", "main")
    else:
        head = commit_files(repo, {"splits.py": "# changed\n"})
    commit_files(repo, {REVIEW: json.dumps(review_record(repo, head, model=OPUS))})
    gate(repo, 1, "review records may only be committed on main by the orchestrator")


def test_pr_cannot_weaken_critical_paths(repo: Path) -> None:
    commit_files(repo, {"ship/critical_paths.txt": "", "splits.py": "# changed\n"})
    gate(repo, 1, "'splits.py'", "need a PASS review record")


def test_policy_bootstraps_only_if_missing_at_base(repo: Path) -> None:
    base = commit_base(repo, {"ship/critical_paths.txt": None})
    git(repo, "merge", "--ff-only", base)
    commit_files(repo, {"ship/critical_paths.txt": "# comment\n\nsplits*.py\n", "splits.py": "# changed\n"})
    gate(repo, 1, "'splits.py'", "need a PASS review record")


def test_renaming_critical_file_is_gated(repo: Path) -> None:
    git(repo, "mv", "splits.py", "notes.txt")
    git(repo, "commit", "-m", "Rename critical code")
    gate(repo, 1, "'splits.py'", "need a PASS review record")


@pytest.mark.parametrize("path", ["metrics_test.py", "a/b/c/metrics_test.py", "a/b/metrics_\n[report].py"])
def test_double_star_matches_top_level_nested_and_unusual_paths(repo: Path, path: str) -> None:
    commit_files(repo, {path: "# changed\n"})
    gate(repo, 1, repr(path), "need a PASS review record")


def test_old_review_cannot_authorize_restoring_old_code(repo: Path) -> None:
    old_head = git(repo, "rev-parse", "main")
    record = review_record(repo, old_head)
    base = commit_base(repo, {"splits.py": "# newer on main\n", REVIEW: json.dumps(record)})
    git(repo, "merge", "--ff-only", base)
    commit_files(repo, {"splits.py": "# initial\n"})
    gate(repo, 1, "reviewed_head predates or diverges from the PR merge-base")


def test_report_is_read_from_base(repo: Path) -> None:
    commit_base(repo, {REPORT: json.dumps({"agent": {"provider": CODEX}})})
    git(repo, "merge", "--ff-only", "main")
    head = commit_files(repo, {REPORT: json.dumps({"agent": {"provider": CLAUDE}})})
    commit_base(repo, {REVIEW: json.dumps(review_record(repo, head))})
    gate(repo, 1, "need an Opus PASS", CODEX)


def test_bad_git_ref_fails_closed(repo: Path) -> None:
    gate(repo, 1, "git rev-parse failed", base="missing-ref")


def test_missing_cli_arguments_are_usage_error(repo: Path) -> None:
    result = subprocess.run([sys.executable, str(CHECKER)], cwd=repo, text=True, capture_output=True)
    assert result.returncode == 2
    assert "usage:" in result.stderr
