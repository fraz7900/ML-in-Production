import json
import os
import subprocess
import sys
from collections.abc import Mapping
from dataclasses import replace
from datetime import datetime
from pathlib import Path
from unittest.mock import Mock

import check_reviews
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
        ["git", *args],
        env={
            **os.environ,
            "GIT_AUTHOR_NAME": "Review Tester",
            "GIT_AUTHOR_EMAIL": "review@example.com",
            "GIT_COMMITTER_NAME": "Review Tester",
            "GIT_COMMITTER_EMAIL": "review@example.com",
        },
        cwd=repo,
        check=True,
        text=True,
        capture_output=True,
    )
    return result.stdout.strip()


def commit_files(repo: Path, files: Mapping[str, str | None]) -> str:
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


def commit_base(repo: Path, files: Mapping[str, str | None]) -> str:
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
    agent_id: str | None = None,
) -> dict[str, object]:
    base = git(repo, "merge-base", "main", head)
    paths = git(repo, "diff", "--name-only", "--no-renames", base, head).splitlines()
    return {
        "schema": 1,
        "task": "T-007",
        "verdict": verdict,
        "reviewed_head": head,
        "base": base,
        "reviewer": {"profile": "review-test", "model": model, "agent_id": agent_id or model},
        "critical_files": paths,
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
            "-I",
            "-S",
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


def test_older_negative_review_does_not_block_pass_on_newer_head(repo: Path) -> None:
    rejected_head = commit_files(repo, {"splits.py": "# needs changes\n"})
    negative = review_record(repo, rejected_head, verdict="FAIL")
    head = commit_files(repo, {"splits.py": "# reviewed\n"})
    passed = review_record(repo, head, written_at=LATE)
    commit_base(repo, {REVIEW: json.dumps(negative), "ship/reviews/T-007.2.json": json.dumps(passed)})
    gate(repo, 0, "review gate passed for T-007")


def test_another_tasks_record_is_ignored(repo: Path) -> None:
    pass_review(repo)
    record = review_record(repo, git(repo, "rev-parse", "HEAD"))
    record["task"] = "T-008"
    commit_base(repo, {"ship/reviews/T-008.1.json": json.dumps(record)})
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
    gate(repo, 1, "need an Astra PASS", "need an Opus PASS", "provider is unknown")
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


def test_bootstrap_uses_defaults_instead_of_head_policy(repo: Path) -> None:
    base = commit_base(repo, {"ship/critical_paths.txt": None})
    git(repo, "merge", "--ff-only", base)
    commit_files(repo, {"ship/critical_paths.txt": "# comment\n", "splits.py": "# changed\n"})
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


@pytest.mark.parametrize(
    "path",
    [
        ".github/workflows/review-gate.yml",
        "scripts/check_reviews.py",
        "scripts/check.sh",
        "scripts/fnmatch.py",
        "ship/critical_paths.txt",
        ".gitmodules",
        "pyproject.toml",
        "uv.lock",
        "tests/conftest.py",
        "sitecustomize.py",
        "Splits.py",
    ],
)
def test_gate_and_configuration_paths_are_critical(repo: Path, path: str) -> None:
    commit_files(repo, {path: "# changed\n"})
    gate(repo, 1, repr(path), "need a PASS review record")


def test_gitlink_change_is_critical_even_if_configured_to_ignore_it(repo: Path) -> None:
    initial = git(repo, "rev-parse", "HEAD")
    commit_files(
        repo,
        {".gitmodules": '[submodule "lib"]\n\tpath = lib\n\turl = ../lib\n\tignore = all\n'},
    )
    git(repo, "update-index", "--add", "--cacheinfo", f"160000,{initial},lib")
    git(repo, "commit", "-m", "Add gitlink")
    git(repo, "switch", "main")
    git(repo, "merge", "--ff-only", BRANCH)
    git(repo, "switch", BRANCH)
    successor = git(repo, "rev-parse", "HEAD")
    git(repo, "config", "diff.ignoreSubmodules", "all")
    git(repo, "update-index", "--add", "--cacheinfo", f"160000,{successor},lib")
    git(repo, "commit", "-m", "Update gitlink")
    gate(repo, 1, "'lib'", "need a PASS review record")


def test_partial_undo_after_review_needs_new_pass(repo: Path) -> None:
    head = commit_files(repo, {"splits.py": "# reviewed\n", "metrics.py": "# reviewed\n"})
    commit_base(repo, {REVIEW: json.dumps(review_record(repo, head))})
    commit_files(repo, {"splits.py": "# initial\n"})
    gate(repo, 1, "critical files changed after reviewed_head")


def test_merge_result_changes_critical_path_renamed_on_main(repo: Path) -> None:
    original = "".join(f"# original line {index}\n" for index in range(20))
    base = commit_base(repo, {"notes.txt": original})
    git(repo, "merge", "--ff-only", base)
    commit_files(repo, {"notes.txt": original + "# PR edit\n"})
    commit_base(repo, {"notes.txt": None, "metrics.py": original})
    gate(repo, 1, "'metrics.py'", "need a PASS review record")


def test_merge_conflict_fails_closed(repo: Path) -> None:
    commit_files(repo, {"notes.txt": "branch version"})
    commit_base(repo, {"notes.txt": "main version"})
    gate(repo, 1, "merge-tree")


def test_criss_cross_merge_result_sees_changes_from_both_merge_bases(repo: Path) -> None:
    left = commit_files(repo, {"splits.py": "# on left\n"})
    git(repo, "switch", "main")
    right = commit_files(repo, {"metrics.py": "# on right\n"})
    git(repo, "merge", "--no-edit", left)
    git(repo, "switch", BRANCH)
    git(repo, "merge", "--no-edit", right)
    head = commit_files(repo, {"splits.py": "# initial\n", "metrics.py": None})
    assert set(git(repo, "merge-base", "--all", "main", head).splitlines()) == {left, right}
    gate(repo, 1, "'splits.py'", "'metrics.py'", "need a PASS review record")
    reviewed = review_record(repo, head)
    reviewed["base"] = git(repo, "rev-parse", "main")
    reviewed["critical_files"] = ["splits.py", "metrics.py"]
    commit_base(repo, {REVIEW: json.dumps(reviewed)})
    gate(repo, 0, "review gate passed")


def test_unresolved_multiple_merge_bases_fail_closed(repo: Path) -> None:
    left = commit_files(repo, {"notes.txt": "branch version"})
    git(repo, "switch", "main")
    right = commit_files(repo, {"notes.txt": "main version"})
    git(repo, "merge", "-s", "ours", "--no-edit", left)
    git(repo, "switch", BRANCH)
    git(repo, "merge", "-s", "ours", "--no-edit", right)
    assert set(git(repo, "merge-base", "--all", "main", "HEAD").splitlines()) == {left, right}
    gate(repo, 1, "merge-tree")


def test_main_rename_after_review_requires_covering_new_critical_path(repo: Path) -> None:
    original = "".join(f"# original line {index}\n" for index in range(20))
    base = commit_base(repo, {"notes.txt": original})
    git(repo, "merge", "--ff-only", base)
    head = commit_files(repo, {"notes.txt": original + "# PR edit\n", "splits.py": "# reviewed\n"})
    record = review_record(repo, head)
    record["critical_files"] = ["splits.py"]
    commit_base(repo, {REVIEW: json.dumps(record)})
    gate(repo, 0, "review gate passed")
    commit_base(repo, {"notes.txt": None, "metrics.py": original})
    gate(repo, 1, "'metrics.py'", "outside reviewed coverage")


def test_main_edit_after_review_changes_critical_merge_result(repo: Path) -> None:
    original = "".join(f"# original line {index}\n" for index in range(20))
    base = commit_base(repo, {"splits.py": original})
    git(repo, "merge", "--ff-only", base)
    head = commit_files(repo, {"splits.py": original + "# PR edit\n"})
    commit_base(repo, {REVIEW: json.dumps(review_record(repo, head))})
    gate(repo, 0, "review gate passed")
    commit_base(repo, {"splits.py": "# main edit\n" + original})
    gate(repo, 1, "'splits.py'", "critical merge result changed since review")


def test_missing_base_policy_still_gates_default_critical_path(repo: Path) -> None:
    base = commit_base(repo, {"ship/critical_paths.txt": None})
    git(repo, "merge", "--ff-only", base)
    commit_files(repo, {"splits.py": "# changed\n"})
    gate(repo, 1, "'splits.py'", "need a PASS review record")


@pytest.mark.parametrize("provider", [CODEX, "   ", None])
def test_opus_only_cannot_supply_astra_pass(repo: Path, provider: str | None) -> None:
    head = commit_files(repo, {"splits.py": "# reviewed\n"})
    commit_base(repo, {REPORT: json.dumps({"agent": {"provider": provider}})})
    commit_base(repo, {REVIEW: json.dumps(review_record(repo, head, model=OPUS))})
    gate(repo, 1, "need an Astra PASS")


def test_one_dual_family_record_cannot_count_twice(repo: Path) -> None:
    head = commit_files(repo, {"splits.py": "# reviewed\n"})
    commit_base(repo, {REPORT: None, REVIEW: json.dumps(review_record(repo, head, model="astra opus"))})
    gate(repo, 1, REVIEW, "reviewer.model", "exactly one supported family")


def test_cross_family_reviews_need_different_agent_ids(repo: Path) -> None:
    head = commit_files(repo, {"splits.py": "# reviewed\n"})
    commit_base(
        repo,
        {
            REPORT: None,
            REVIEW: json.dumps(review_record(repo, head, agent_id="reviewer-one")),
            "ship/reviews/T-007.2.json": json.dumps(
                review_record(repo, head, model=OPUS, agent_id="reviewer-one")
            ),
        },
    )
    gate(repo, 1, "different agent_ids")


@pytest.mark.parametrize("model", ["octopus", "not-opus"])
def test_near_match_is_malformed(repo: Path, model: str) -> None:
    head = pass_review(repo)
    commit_base(
        repo,
        {REPORT: None, "ship/reviews/T-007.2.json": json.dumps(review_record(repo, head, model=model))},
    )
    gate(repo, 1, "ship/reviews/T-007.2.json", "reviewer.model", "exactly one supported family")


@pytest.mark.parametrize(
    ("path", "content"),
    [
        (REVIEW, '"verdict": "FAIL"'),
        (REPORT, '"agent": {"provider": "codex-academic/gpt-6.2-sol"}'),
    ],
)
def test_duplicate_json_keys_fail(repo: Path, path: str, content: str) -> None:
    head = commit_files(repo, {"splits.py": "# reviewed\n"})
    files = {
        REVIEW: json.dumps(review_record(repo, head)),
        REPORT: json.dumps({"agent": {"provider": CLAUDE}}),
    }
    files[path] = "{" + content + ", " + files[path][1:]
    commit_base(repo, files)
    gate(repo, 1, path, "duplicate JSON key")


def test_malformed_record_for_another_task_fails(repo: Path) -> None:
    pass_review(repo)
    path = "ship/reviews/T-008.1.json"
    commit_base(repo, {path: "invalid JSON"})
    gate(repo, 1, path, "invalid JSON")


@pytest.mark.parametrize(
    "name", ["T-007.json", "T-007.2.JSON", "t-007.2.json", "T-007-2.json", "T-００７.2.json"]
)
def test_misnamed_records_fail(repo: Path, name: str) -> None:
    head = pass_review(repo)
    path = f"ship/reviews/{name}"
    commit_base(repo, {path: json.dumps(review_record(repo, head, verdict="FAIL", written_at=LATE))})
    gate(repo, 1, path, "filename")


def test_unicode_task_branch_rejected(repo: Path) -> None:
    commit_files(repo, {"splits.py": "# changed\n"})
    gate(repo, 1, "critical changes need an agent task branch", branch="agent/T-００７-reviews")


def test_symlinked_base_policy_fails(repo: Path) -> None:
    git(repo, "switch", "main")
    policy = repo / "ship/critical_paths.txt"
    policy.unlink()
    policy.symlink_to("splits*.py")
    git(repo, "add", "ship/critical_paths.txt")
    git(repo, "commit", "-m", "Set policy symlink")
    git(repo, "switch", BRANCH)
    commit_files(repo, {"splits.py": "# changed\n"})
    gate(repo, 1, "ship/critical_paths.txt", "regular file")


def test_force_push_requires_current_review_and_ignores_stale_negatives(repo: Path) -> None:
    root = git(repo, "rev-parse", "HEAD")
    stale = commit_files(repo, {"splits.py": "# previous PR\n"})
    commit_base(
        repo,
        {
            REVIEW: json.dumps(review_record(repo, stale)),
            "ship/reviews/T-007.2.json": json.dumps(
                review_record(repo, stale, verdict="FAIL", written_at=LATEST)
            ),
        },
    )
    git(repo, "reset", "--hard", root)
    head = commit_files(repo, {"splits.py": "# rebased PR\n"})
    gate(repo, 1, "outside the PR head's history", "need a PASS review record")
    commit_base(repo, {"ship/reviews/T-007.3.json": json.dumps(review_record(repo, head))})
    gate(repo, 0, "outside the PR head's history", "review gate passed")


def test_missing_reviewed_head_is_ignored(repo: Path) -> None:
    head = pass_review(repo)
    stale = review_record(repo, head)
    untracked = repo / "untracked.txt"
    untracked.write_text("unreachable object", encoding="utf-8")
    stale["reviewed_head"] = git(repo, "hash-object", untracked.name)
    path = "ship/reviews/T-007.2.json"
    commit_base(repo, {path: json.dumps(stale)})
    gate(repo, 0, path, "missing commit", "review gate passed")


@pytest.mark.parametrize(
    ("field", "value"), [("critical_files", []), ("written_at", EARLY.replace("T", "x"))]
)
def test_record_metadata_is_validated(repo: Path, field: str, value: object) -> None:
    head = commit_files(repo, {"splits.py": "# changed\n"})
    record = review_record(repo, head)
    record[field] = value
    commit_base(repo, {REVIEW: json.dumps(record)})
    gate(repo, 1, REVIEW, field)


def test_pass_with_review_base_outside_main_history_fails(repo: Path) -> None:
    head = commit_files(repo, {"splits.py": "# changed\n"})
    record = review_record(repo, head)
    record["base"] = head
    commit_base(repo, {REVIEW: json.dumps(record)})
    gate(repo, 1, REVIEW, "review base")


def test_opus_fail_without_opus_pass_blocks_claude_task(repo: Path) -> None:
    head = pass_review(repo)
    commit_base(
        repo,
        {
            REVIEW: json.dumps(review_record(repo, head, written_at=LATEST)),
            "ship/reviews/T-007.2.json": json.dumps(
                review_record(repo, head, model=OPUS, verdict="FAIL", written_at=LATE)
            ),
        },
    )
    gate(repo, 1, "Opus FAIL")


def test_explicit_base_sha_ignores_colliding_tag(repo: Path) -> None:
    trusted_base = git(repo, "rev-parse", "main")
    head = commit_files(repo, {"splits.py": "# changed\n"})
    git(repo, "tag", "origin/main", head)
    git(repo, "update-ref", "refs/remotes/origin/main", trusted_base)
    gate(repo, 1, "need a PASS review record", base=trusted_base)


def test_a1_scoped_diff_matches_literal_directory_descendants(repo: Path) -> None:
    before = git(repo, "rev-parse", "HEAD")
    after = commit_files(repo, {"notes[1]/page.txt": "new page", "notes1/page.txt": "other page"})
    assert check_reviews.Git(repo).changed_paths(before, after, {"notes[1]"}) == ["notes[1]/page.txt"]


def test_a2_approval_must_follow_both_cutoffs(repo: Path) -> None:
    head = git(repo, "rev-parse", "HEAD")
    record = review_record(repo, head, written_at=LATE)
    approval = check_reviews.read_review(REVIEW, json.dumps(record), "T-007")
    before = datetime.fromisoformat(EARLY)
    after = datetime.fromisoformat(LATEST)
    assert check_reviews.passes_after_cutoffs([approval], before, before) == [approval]
    assert check_reviews.passes_after_cutoffs([approval], after, before) == []
    assert check_reviews.passes_after_cutoffs([approval], before, after) == []
    assert check_reviews.passes_after_cutoffs([approval], approval.written_at, before) == []


def test_a2_missing_agent_id_is_read_as_null(repo: Path) -> None:
    head = git(repo, "rev-parse", "HEAD")
    record = review_record(repo, head)
    record["reviewer"] = {"profile": "review-test", "model": OPUS}
    assert check_reviews.read_review(REVIEW, json.dumps(record), "T-007").agent_id is None


@pytest.mark.parametrize(
    ("model", "family"),
    [
        ("Anthropic/Claude-Opus-5-5", "Opus"),
        ("claude-opus-5-5[1m]", "Opus"),
        ("OpenAI/GPT-6.3-Astra", "Astra"),
    ],
)
def test_a3_reviewer_model_variants_map_to_family(repo: Path, model: str, family: str) -> None:
    head = git(repo, "rev-parse", "HEAD")
    record = review_record(repo, head, model=model)
    assert check_reviews.read_review(REVIEW, json.dumps(record), "T-007").family == family


@pytest.mark.parametrize("offset", ["+00:60", "+00:99", "+01:99", "-15:00", ""])
def test_a4_invalid_review_offset_is_rejected(repo: Path, offset: str) -> None:
    head = git(repo, "rev-parse", "HEAD")
    record = review_record(repo, head, written_at=f"2026-12-16T12:00:00{offset}")
    with pytest.raises(ValueError, match="written_at"):
        check_reviews.read_review(REVIEW, json.dumps(record), "T-007")


@pytest.mark.parametrize(
    "path", ["pkg/x.pyc", "pkg/__pycache__/notes.txt", "pkg/x.so", "pkg/x.pth", "pkg/__init__.py"]
)
def test_o1_required_patterns_classify_artifact_paths(repo: Path, path: str) -> None:
    base = commit_base(repo, {"ship/critical_paths.txt": "splits*.py\n"})
    git(repo, "merge", "--ff-only", base)
    head = commit_files(repo, {path: "placeholder"})
    git_repo = check_reviews.Git(repo)
    assert check_reviews.critical_files(
        git_repo.changes(base, head), check_reviews.critical_patterns(git_repo, base)
    ) == {path}


def test_o1_new_root_python_file_is_critical(repo: Path) -> None:
    base = git(repo, "rev-parse", "main")
    root_add = commit_files(repo, {"example.py": "# initial\n", "pkg/example.py": "# initial\n"})
    root_edit = commit_files(repo, {"example.py": "# edited\n"})
    git_repo = check_reviews.Git(repo)
    patterns = check_reviews.critical_patterns(git_repo, base)
    assert check_reviews.critical_files(git_repo.changes(base, root_add), patterns) == {"example.py"}
    assert check_reviews.critical_files(git_repo.changes(root_add, root_edit), patterns) == set()


@pytest.mark.parametrize("verdict", ["FAIL", "INCONCLUSIVE"])
def test_o2_negative_descendant_revokes_approval(repo: Path, verdict: str) -> None:
    head = git(repo, "rev-parse", "HEAD")
    approval = check_reviews.read_review(REVIEW, json.dumps(review_record(repo, head)), "T-007")
    negative = replace(approval, verdict=verdict, head="descendant")
    git_repo = Mock(spec=check_reviews.Git)
    git_repo.ancestor.return_value = True
    assert check_reviews.revoking_review(git_repo, approval, [negative]) is negative
    git_repo.ancestor.assert_called_once_with(approval.head, negative.head)
    git_repo.ancestor.return_value = False
    assert check_reviews.revoking_review(git_repo, approval, [negative]) is None
