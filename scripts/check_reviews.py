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
REVIEWS = "ship/reviews/"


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

    def tree(self, ref: str, path: str) -> dict[str, bytes]:
        entries = {}
        for entry in self.run("ls-tree", "-z", ref, "--", path).stdout.rstrip(b"\0").split(b"\0"):
            if entry:
                metadata, name = entry.split(b"\t", 1)
                entries[os.fsdecode(name)] = metadata.split()[1]
        return entries

    def blob(self, ref: str, path: str, kind: bytes) -> str:
        if kind != b"blob":
            raise ValueError(f"{path!r}: expected a Git blob")
        try:
            return self.run("show", "--no-textconv", f"{ref}:{path}").stdout.decode("utf-8")
        except UnicodeError as exc:
            raise ValueError(f"{path!r}: expected UTF-8 ({exc})") from exc

    def ancestor(self, earlier: str, later: str) -> bool:
        result = self.run("merge-base", "--is-ancestor", earlier, later, allow_difference=True)
        return result.returncode == 0


@dataclass(frozen=True)
class Review:
    path: str
    verdict: str
    head: str
    model: str
    written_at: datetime

    @property
    def opus(self) -> bool:
        return "opus" in self.model.casefold()


def reject_json_constant(token: str) -> NoReturn:
    raise ValueError(f"unexpected constant {token}")


def read_object(content: str) -> dict[str, object]:
    try:
        value = json.loads(content, parse_constant=reject_json_constant)
    except (ValueError, RecursionError) as exc:
        raise ValueError(f"invalid JSON ({exc})") from exc
    if not isinstance(value, dict):
        raise ValueError("expected a JSON object")
    return value


def read_review(path: str, content: str, task: str) -> Review:
    record = read_object(content)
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
    model = reviewer.get("model")
    if not isinstance(model, str) or not isinstance(reviewer.get("profile"), str):
        raise ValueError("reviewer.model and reviewer.profile must be strings")
    agent_id = reviewer.get("agent_id")
    if "agent_id" not in reviewer or (agent_id is not None and not isinstance(agent_id, str)):
        raise ValueError("reviewer.agent_id must be a string or null")

    files = record.get("critical_files")
    if not isinstance(files, list) or not all(isinstance(file, str) for file in files):
        raise ValueError("critical_files must be an array of strings")
    findings = record.get("findings")
    if "findings" not in record or (findings is not None and not isinstance(findings, dict)):
        raise ValueError("findings must be an object or null")
    timestamp = record.get("written_at")
    if not isinstance(timestamp, str):
        raise ValueError("written_at must be an ISO 8601 timestamp with timezone")
    try:
        written_at = datetime.fromisoformat(timestamp)
    except ValueError as exc:
        raise ValueError("written_at must be an ISO 8601 timestamp with timezone") from exc
    if written_at.utcoffset() is None:
        raise ValueError("written_at must include a timezone")

    return Review(path, verdict, head, model, written_at)


def load_reviews(git: Git, base: str, task: str) -> list[Review]:
    reviews = []
    for path, kind in git.tree(base, REVIEWS).items():
        name = path.removeprefix(REVIEWS)
        if not fnmatchcase(name, f"{task}.*.json"):
            continue
        try:
            if not re.fullmatch(rf"{task}\.[1-9][0-9]*\.json", name):
                raise ValueError(f"expected a filename of the form {task}.<positive integer>.json")
            reviews.append(read_review(path, git.blob(base, path, kind), task))
        except ValueError as exc:
            raise ValueError(f"{path!r}: {exc}") from exc
    return reviews


def worker_provider(git: Git, base: str, task: str) -> str | None:
    path = f"ship/reports/{task}.json"
    kind = git.tree(base, path).get(path)
    if kind is None:
        return None
    try:
        agent = read_object(git.blob(base, path, kind)).get("agent")
        if agent is None:
            return None
        if not isinstance(agent, dict):
            raise ValueError("agent must be an object or null")
        provider = agent.get("provider")
        if provider is not None and not isinstance(provider, str):
            raise ValueError("agent.provider must be a string or null")
        return provider
    except ValueError as exc:
        raise ValueError(f"{path!r}: {exc}") from exc


def critical_paths(git: Git, base: str, head: str, changed: list[str]) -> list[str]:
    ref = base
    kind = git.tree(base, CRITICAL_PATHS).get(CRITICAL_PATHS)
    if kind is None:
        ref = head
        kind = git.tree(head, CRITICAL_PATHS).get(CRITICAL_PATHS)
    if kind is None:
        raise ValueError(f"{CRITICAL_PATHS} is missing from both base and head")
    patterns = []
    for line in git.blob(ref, CRITICAL_PATHS, kind).splitlines():
        pattern = line.strip()
        if pattern and not pattern.startswith("#"):
            patterns.append(pattern)
            if pattern.startswith("**/"):
                patterns.append(pattern.removeprefix("**/"))
    return [path for path in changed if any(fnmatchcase(path, pattern) for pattern in patterns)]


def disqualification(git: Git, review: Review, head: str, merge_base: str, critical: list[str]) -> str | None:
    if review.verdict != "PASS":
        return "does not qualify as a PASS and counts toward the newest verdict"
    if not git.ancestor(review.head, head):
        return "does not qualify because reviewed_head is outside the PR head's history"
    if not git.ancestor(merge_base, review.head):
        return "does not qualify because reviewed_head predates or diverges from the PR merge-base"
    diff = git.run(
        "diff",
        "--no-renames",
        "--no-ext-diff",
        "--no-textconv",
        "--quiet",
        review.head,
        head,
        "--",
        *critical,
        allow_difference=True,
    )
    if diff.returncode:
        return "does not qualify because critical files changed after reviewed_head"
    return None


def newest_verdict_problem(reviews: list[Review], passes: list[Review], label: str) -> str | None:
    newest_pass = max(passes, key=lambda review: review.written_at, default=None)
    negative = max(
        (review for review in reviews if review.verdict != "PASS"),
        key=lambda review: review.written_at,
        default=None,
    )
    if newest_pass and negative and negative.written_at >= newest_pass.written_at:
        return (
            f"{label} {negative.verdict} in {negative.path} is newer than or equal to "
            f"the newest qualifying PASS in {newest_pass.path}"
        )
    return None


def check(repo: Path, base_ref: str, head_ref: str, branch: str) -> int:
    git = Git(repo)
    base, head = git.commit(base_ref), git.commit(head_ref)
    diff_range = f"{base}...{head}"
    diff = git.run("diff", "--name-only", "--no-renames", "-z", diff_range, "--")
    changed = [os.fsdecode(path) for path in diff.stdout.split(b"\0") if path]
    critical = critical_paths(git, base, head, changed)
    if critical:
        print("critical files found:")
        for path in critical:
            print(f"  {path!r}")

    if any(path.startswith(REVIEWS) for path in changed):
        records_diff = git.run(
            "diff", "--name-only", "--no-renames", "--diff-filter=d", "-z", diff_range, "--", REVIEWS
        )
        if records_diff.stdout:
            raise ValueError("review records may only be committed on main by the orchestrator")
    if not critical:
        print("no critical changes")
        return 0

    match = re.fullmatch(r"agent/(T-\d{3,})-.+", branch)
    if not match:
        raise ValueError("critical changes need an agent task branch and review records")
    task = match[1]
    reviews = load_reviews(git, base, task)
    provider = worker_provider(git, base, task)
    merge_base = git.run("merge-base", base, head).stdout.decode().strip()
    if not reviews:
        print(f"no review records for {task} on main")
    passes = []
    for review in reviews:
        reason = disqualification(git, review, head, merge_base, critical)
        print(f"{review.path!r} ({review.model!r}, {review.verdict}): {reason or 'qualifies'}")
        if reason is None:
            passes.append(review)

    problems = []
    if not passes:
        problems.append(
            f"need a PASS review record for {task} on main covering the critical changes at {head}"
        )
    if problem := newest_verdict_problem(reviews, passes, "overall"):
        problems.append(problem)

    opus_passes = [review for review in passes if review.opus]
    provider_key = (provider or "").casefold()
    if not opus_passes and (not provider_key or "codex" in provider_key or "sol" in provider_key):
        author = f"the worker provider is {provider!r}" if provider else "the worker provider is unknown"
        problems.append(f"need an Opus PASS for {task} because {author}")
    if problem := newest_verdict_problem([review for review in reviews if review.opus], opus_passes, "Opus"):
        problems.append(problem)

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
    except (ValueError, OSError) as exc:
        print(f"review gate failed: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
