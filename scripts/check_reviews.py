"""Enforce recorded reviews for critical pull request changes."""

import argparse
import json
import os
import re
import subprocess
import sys
from dataclasses import dataclass
from datetime import datetime
from fnmatch import fnmatchcase
from pathlib import Path
from typing import NoReturn

CRITICAL_PATHS = "ship/critical_paths.txt"
REVIEWS = "ship/reviews"
RECORD_NAME = re.compile(r"(T-[0-9]{3})\.[1-9][0-9]*\.json")
TIMESTAMP = re.compile(
    r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?(?:Z|[+-][0-9]{2}:[0-9]{2})"
)
DEFAULT_PATTERNS = (
    "splits*.py",
    "**/splits*.py",
    "metrics*.py",
    "**/metrics*.py",
    "eval*.py",
    "**/eval*.py",
    "leakage*.py",
    "**/leakage*.py",
    "schemas/**",
    "ship/**",
    "scripts/check*.py",
)
# These paths must stay gated even when checking a base with an older policy.
REQUIRED_PATTERNS = (
    ".github/**",
    ".gitmodules",
    "**/.gitattributes",
    "scripts/**",
    CRITICAL_PATHS,
    "pyproject.toml",
    "uv.lock",
    ".pre-commit-config.yaml",
    ".secrets.baseline",
    "**/conftest.py",
    "**/sitecustomize.py",
    "**/usercustomize.py",
    "pytest.ini",
    "setup.cfg",
    "ruff.toml",
    ".ruff.toml",
    "mypy.ini",
    ".coveragerc",
    "uv.toml",
)


class Git:
    def __init__(self, repo: Path) -> None:
        self.repo = repo

    def run(self, *args: str, allow_difference: bool = False) -> subprocess.CompletedProcess[bytes]:
        result = subprocess.run(["git", "--literal-pathspecs", *args], cwd=self.repo, capture_output=True)
        if result.returncode != 0 and not (allow_difference and result.returncode == 1):
            detail = os.fsdecode(result.stderr).strip() or f"exit {result.returncode}"
            raise ValueError(f"git {args[0]} failed: {detail}")
        return result

    def commit(self, ref: str) -> str:
        return (
            self.run("rev-parse", "--verify", "--end-of-options", f"{ref}^{{commit}}").stdout.decode().strip()
        )

    def tree(self, ref: str, path: str, *, recursive: bool = False) -> dict[str, bytes]:
        flags = ["-r", "-t"] if recursive else []
        entries = {}
        for entry in self.run("ls-tree", "-z", *flags, ref, "--", path).stdout.split(b"\0"):
            if entry:
                metadata, name = entry.split(b"\t", 1)
                entries[os.fsdecode(name)] = metadata.split()[0]
        return entries

    def blob(self, ref: str, path: str, mode: bytes) -> str:
        if mode not in (b"100644", b"100755"):
            raise ValueError(f"{path!r}: expected a regular file")
        try:
            return self.run("show", "--no-textconv", f"{ref}:{path}").stdout.decode("utf-8")
        except UnicodeError as exc:
            raise ValueError(f"{path!r}: expected UTF-8 ({exc})") from exc

    def has_commit(self, sha: str) -> bool:
        result = subprocess.run(
            ["git", "cat-file", "--batch-check=%(objecttype)"],
            cwd=self.repo,
            input=f"{sha}\n".encode(),
            capture_output=True,
            check=True,
        )
        return result.stdout == b"commit\n"

    def ancestor(self, earlier: str, later: str) -> bool:
        result = self.run("merge-base", "--is-ancestor", earlier, later, allow_difference=True)
        return result.returncode == 0

    def merge_tree(self, base: str, head: str) -> str:
        try:
            return self.run("merge-tree", "--write-tree", "--no-messages", base, head).stdout.decode().strip()
        except ValueError as exc:
            raise ValueError(
                f"cannot compute a clean merge result (conflict or unresolved merge bases): {exc}"
            ) from exc

    def changes(self, before: str, after: str) -> dict[str, bool]:
        diff = self.run(
            "diff",
            "--raw",
            "-z",
            "--no-renames",
            "--ignore-submodules=none",
            "--no-ext-diff",
            "--no-textconv",
            before,
            after,
            "--",
        )
        # With renames disabled, each raw diff entry is one header and one path.
        fields = diff.stdout.split(b"\0")
        return {
            os.fsdecode(path): b"160000" in header[1:].split()[:2]
            for header, path in zip(fields[0:-1:2], fields[1::2], strict=True)
        }


@dataclass(frozen=True)
class Review:
    path: str
    task: str
    verdict: str
    head: str
    base: str
    model: str
    agent_id: str | None
    critical_files: frozenset[str]
    written_at: datetime

    @property
    def family(self) -> str | None:
        model = self.model.strip().casefold()
        if re.fullmatch(r"(?:gpt-[0-9]+(?:\.[0-9]+)*-)?astra", model):
            return "Astra"
        if re.fullmatch(r"(?:claude[- ])?opus(?:[- ][0-9]+(?:[.-][0-9]+)*)?", model):
            return "Opus"
        return None


def reject_json_constant(token: str) -> NoReturn:
    raise ValueError(f"unexpected constant {token}")


def unique_keys(pairs: list[tuple[str, object]]) -> dict[str, object]:
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError(f"duplicate JSON key {key!r}")
        obj[key] = value
    return obj


def read_object(content: str) -> dict[str, object]:
    try:
        value = json.loads(content, parse_constant=reject_json_constant, object_pairs_hook=unique_keys)
    except (ValueError, RecursionError) as exc:
        raise ValueError(f"invalid JSON ({exc})") from exc
    if not isinstance(value, dict):
        raise ValueError("expected a JSON object")
    return value


def read_review(path: str, content: str, task: str) -> Review:
    record = read_object(content)
    if record.keys() - {
        "schema",
        "task",
        "verdict",
        "reviewed_head",
        "base",
        "reviewer",
        "critical_files",
        "findings",
        "written_at",
    }:
        raise ValueError("unknown review fields")
    schema = record.get("schema")
    if type(schema) is not int or schema != 1:
        raise ValueError("schema must be 1")
    if record.get("task") != task:
        raise ValueError(f"task must be {task}")
    verdict = record.get("verdict")
    if not isinstance(verdict, str) or verdict not in ("PASS", "FAIL", "INCONCLUSIVE"):
        raise ValueError("verdict must be PASS, FAIL, or INCONCLUSIVE")

    head = record.get("reviewed_head")
    if not isinstance(head, str) or not re.fullmatch(r"[0-9a-fA-F]{40}", head):
        raise ValueError("reviewed_head must be a full 40-hex SHA")
    base = record.get("base")
    if not isinstance(base, str) or not re.fullmatch(r"[0-9a-fA-F]{40}", base):
        raise ValueError("base must be a full 40-hex SHA")

    reviewer = record.get("reviewer")
    if not isinstance(reviewer, dict):
        raise ValueError("reviewer must be an object")
    if reviewer.keys() != {"model", "profile", "agent_id"}:
        raise ValueError("reviewer must contain exactly model, profile, and agent_id")
    model = reviewer.get("model")
    if not isinstance(model, str) or not isinstance(reviewer.get("profile"), str):
        raise ValueError("reviewer.model and reviewer.profile must be strings")
    agent_id = reviewer.get("agent_id")
    if "agent_id" not in reviewer or (agent_id is not None and not isinstance(agent_id, str)):
        raise ValueError("reviewer.agent_id must be a string or null")

    files = record.get("critical_files")
    if not isinstance(files, list) or not all(isinstance(file, str) for file in files):
        raise ValueError("critical_files must be an array of strings")
    if len(files) != len(set(files)) or any(
        "\0" in file or not file or any(part in ("", ".", "..") for part in file.split("/")) for file in files
    ):
        raise ValueError("critical_files must contain unique repository-relative paths")
    findings = record.get("findings")
    if "findings" not in record or (findings is not None and not isinstance(findings, dict)):
        raise ValueError("findings must be an object or null")
    timestamp = record.get("written_at")
    if not isinstance(timestamp, str) or not TIMESTAMP.fullmatch(timestamp):
        raise ValueError("written_at must be an ISO 8601 timestamp with timezone")
    try:
        written_at = datetime.fromisoformat(timestamp)
    except ValueError as exc:
        raise ValueError("written_at must be an ISO 8601 timestamp with timezone") from exc
    if written_at.utcoffset() is None:
        raise ValueError("written_at must include a timezone")

    return Review(
        path, task, verdict, head.lower(), base.lower(), model, agent_id, frozenset(files), written_at
    )


def load_reviews(git: Git, base: str) -> list[Review]:
    reviews = []
    for path, mode in git.tree(base, REVIEWS, recursive=True).items():
        if mode == b"040000" and (path == REVIEWS or REVIEWS.startswith(f"{path}/")):
            continue
        try:
            match = RECORD_NAME.fullmatch(path.removeprefix(f"{REVIEWS}/"))
            if not match:
                raise ValueError("expected a review filename of the form T-NNN.<positive integer>.json")
            reviews.append(read_review(path, git.blob(base, path, mode), match[1]))
        except ValueError as exc:
            raise ValueError(f"{path!r}: {exc}") from exc
    return reviews


def worker_author(git: Git, base: str, task: str) -> tuple[str | None, bool]:
    path = f"ship/reports/{task}.json"
    mode = git.tree(base, path).get(path)
    if mode is None:
        return None, True
    try:
        agent = read_object(git.blob(base, path, mode)).get("agent")
        if agent is None:
            return None, True
        if not isinstance(agent, dict):
            raise ValueError("agent must be an object or null")
        provider = agent.get("provider")
        model = agent.get("model")
        if provider is not None and not isinstance(provider, str):
            raise ValueError("agent.provider must be a string or null")
        if model is not None and not isinstance(model, str):
            raise ValueError("agent.model must be a string or null")

        provider = (provider or "").strip()
        # The single-review path is reserved for recognized Claude workers.
        claude = re.fullmatch(
            r"claude(?:-default|[0-9]+)?/claude-(?:sonnet|opus|haiku)(?:-[0-9]+)*",
            provider.casefold(),
        )
        return provider or None, not claude or "sol" in (model or "").casefold()
    except ValueError as exc:
        raise ValueError(f"{path!r}: {exc}") from exc


def critical_patterns(git: Git, base: str) -> set[str]:
    mode = git.tree(base, CRITICAL_PATHS).get(CRITICAL_PATHS)
    patterns = set(DEFAULT_PATTERNS)
    if mode is not None:
        policy = git.blob(base, CRITICAL_PATHS, mode)
        patterns = {line for raw in policy.splitlines() if (line := raw.strip()) and not line.startswith("#")}
        if not patterns or "\0" in policy:
            raise ValueError(f"{CRITICAL_PATHS!r}: expected a nonempty policy of path globs")
    patterns.update(REQUIRED_PATTERNS)
    patterns = {pattern.casefold() for pattern in patterns}
    patterns.update(pattern[3:] for pattern in list(patterns) if pattern.startswith("**/"))
    return patterns


def critical_files(changes: dict[str, bool], patterns: set[str]) -> set[str]:
    return {
        path
        for path, gitlink in changes.items()
        if gitlink or any(fnmatchcase(path.casefold(), pattern) for pattern in patterns)
    }


def disqualification(
    git: Git,
    review: Review,
    base: str,
    head: str,
    current_merge: str,
    merge_bases: list[str],
    critical: set[str],
    patterns: set[str],
) -> str | None:
    if not all(git.ancestor(merge_base, review.head) for merge_base in merge_bases):
        return "does not qualify because reviewed_head predates or diverges from the PR merge-base"
    if not git.has_commit(review.base) or not git.ancestor(review.base, base):
        return "does not qualify because the recorded review base is outside the trusted base's history"

    reviewed_merge = git.merge_tree(review.base, review.head)
    expected = critical_files(git.changes(review.base, reviewed_merge), critical_patterns(git, review.base))
    if review.critical_files != expected:
        missing = sorted(expected - review.critical_files)
        extra = sorted(review.critical_files - expected)
        return (
            "does not qualify because critical_files differs from the reviewed merge "
            f"(missing {missing!r}, extra {extra!r})"
        )

    covered = critical | critical_files(git.changes(base, review.head), patterns)
    if covered.intersection(git.changes(review.head, head)):
        return "does not qualify because critical files changed after reviewed_head"
    if uncovered := critical - review.critical_files:
        return f"does not qualify because critical paths are outside reviewed coverage: {sorted(uncovered)!r}"
    if changed := critical.intersection(git.changes(reviewed_merge, current_merge)):
        return f"does not qualify because the critical merge result changed since review: {sorted(changed)!r}"
    return None


def newest_verdict_problem(reviews: list[Review], passes: list[Review], label: str) -> str | None:
    newest_pass = max(passes, key=lambda review: review.written_at, default=None)
    negative = max(
        (review for review in reviews if review.verdict != "PASS"),
        key=lambda review: review.written_at,
        default=None,
    )
    if negative is None:
        return None
    if newest_pass is None:
        return f"{label} {negative.verdict} in {negative.path} has no later qualifying PASS"
    if negative.written_at >= newest_pass.written_at:
        return (
            f"{label} {negative.verdict} in {negative.path} is newer than or equal to "
            f"the newest qualifying PASS in {newest_pass.path}"
        )
    return None


def check(repo: Path, base_ref: str, head_ref: str, branch: str) -> int:
    git = Git(repo)
    base, head = git.commit(base_ref), git.commit(head_ref)
    current_merge = git.merge_tree(base, head)
    changed = git.changes(base, current_merge)
    patterns = critical_patterns(git, base)
    critical = critical_files(changed, patterns)
    if critical:
        print("critical files found:")
        for path in sorted(critical):
            print(f"  {path!r}")

    if any(path.casefold().split("/")[:2] == ["ship", "reviews"] for path in changed):
        raise ValueError("review records may only be committed on main by the orchestrator")

    all_reviews = load_reviews(git, base)
    if not critical:
        print("no critical changes")
        return 0

    match = re.fullmatch(r"agent/(T-[0-9]{3})-.+", branch)
    if not match:
        raise ValueError("critical changes need an agent task branch and review records")
    task = match[1]
    provider, dual_review = worker_author(git, base, task)
    merge_bases = git.run("merge-base", "--all", base, head).stdout.decode().splitlines()
    lineage = []
    passes: list[Review] = []
    for review in all_reviews:
        reason: str | None
        if review.task != task:
            continue
        if not git.has_commit(review.head):
            reason = "ignored because reviewed_head is a missing commit"
        elif not git.ancestor(review.head, head):
            reason = "ignored because reviewed_head is outside the PR head's history"
        else:
            lineage.append(review)
            if review.verdict == "PASS":
                reason = disqualification(
                    git, review, base, head, current_merge, merge_bases, critical, patterns
                )
                if reason is None:
                    passes.append(review)
            else:
                reason = "counts toward the newest verdict"
        print(f"{review.path!r} ({review.model!r}, {review.verdict}): {reason or 'qualifies'}")

    problems = []
    if not dual_review and not passes:
        problems.append(
            f"need a PASS review record for {task} on main covering the critical changes at {head}"
        )
    if problem := newest_verdict_problem(lineage, passes, "overall"):
        problems.append(problem)

    family_passes = {}
    for family in ("Astra", "Opus"):
        group = [review for review in passes if review.family == family]
        family_passes[family] = group
        if dual_review and not group:
            author = f"the worker provider is {provider!r}" if provider else "the worker provider is unknown"
            problems.append(
                f"need an {family} PASS for {task} covering the critical changes at {head} because {author}"
            )
        if problem := newest_verdict_problem(
            [review for review in lineage if review.family == family], group, family
        ):
            problems.append(problem)

    astra = {review.agent_id.strip().casefold() for review in family_passes["Astra"] if review.agent_id}
    opus = {review.agent_id.strip().casefold() for review in family_passes["Opus"] if review.agent_id}
    if (
        dual_review
        and all(family_passes.values())
        and not any(first != second for first in astra - {""} for second in opus - {""})
    ):
        problems.append(f"need distinct Astra and Opus PASS records with different agent_ids for {task}")

    for problem in problems:
        print(problem, file=sys.stderr)
    if not problems:
        print(f"review gate passed for {task}")
    return int(bool(problems))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", required=True)
    parser.add_argument("--head", required=True)
    parser.add_argument("--branch", required=True)
    parser.add_argument("--repo", type=Path, default=Path.cwd())
    args = parser.parse_args()
    try:
        return check(args.repo, args.base, args.head, args.branch)
    except (ValueError, OSError, subprocess.SubprocessError) as exc:
        print(f"review gate failed: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
