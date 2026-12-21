"""Collect read-only evidence for a merge-main restack from the repository root."""

import argparse
import json
import os
import re
import subprocess
from datetime import datetime
from fnmatch import fnmatchcase
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory

DIFF = ("--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", "--binary", "--full-index")
CRITICAL_AREAS = ("packages/shared/",) + tuple(
    f"services/backend/src/{area}/" for area in ("auth", "rooms", "calls", "consent", "safety")
)
CI_LIMIT = 1000
# The yaarian workflow runs the backend suite, including lock-sites.test.ts.
REQUIRED_WORKFLOWS = {"check", "yaarian"}
UNCHANGED_RANGE_ROW = re.compile(r"\s*(\d+):\s+[0-9a-f]+\s+=\s+(\d+):\s+[0-9a-f]+(?:\s.*)?")
REVIEW_VERDICTS = ("PASS", "FAIL", "INCONCLUSIVE")


def run(
    *command: str, data: bytes | None = None, env: dict[str, str] | None = None, allow_one: bool = False
) -> subprocess.CompletedProcess[bytes]:
    result = subprocess.run(command, input=data, env=env, capture_output=True)
    if result.returncode != 0 and not (allow_one and result.returncode == 1):
        detail = os.fsdecode(result.stderr).strip()
        raise ValueError(f"{' '.join(command)} exited {result.returncode}: {detail}")
    return result


def git(*args: str, data: bytes | None = None) -> bytes:
    return run(
        "git", "--no-optional-locks", *args, data=data, env={**os.environ, "GIT_NO_LAZY_FETCH": "1"}
    ).stdout


def git_text(*args: str) -> str:
    return os.fsdecode(git(*args)).rstrip("\n")


def resolve_commit(revision: str) -> str:
    return git_text("rev-parse", "--verify", "--end-of-options", f"{revision}^{{commit}}")


def paths_changed(revisions: str) -> list[str]:
    return [
        os.fsdecode(path)
        for path in git("diff", "--name-only", "--no-renames", "-z", revisions).split(b"\0")
        if path
    ]


def patches(commit_range: str) -> tuple[list[dict[str, str]], list[bytes]]:
    entries, diffs = [], []
    commits = git_text("rev-list", "--no-merges", "--reverse", "--topo-order", commit_range)
    for commit in commits.splitlines():
        diff = git("show", "--format=", *DIFF, commit)
        patch_id = git("patch-id", "--stable", data=diff).decode().split(" ", 1)[0]
        entries.append({"commit": commit, "patch_id": patch_id})
        diffs.append(diff)
    return entries, diffs


def unchanged_range(comparison: str, count: int) -> bool:
    rows = comparison.splitlines()
    if len(rows) != count:
        return False
    for position, row in enumerate(rows, start=1):
        match = UNCHANGED_RANGE_ROW.fullmatch(row)
        if match is None or (int(match[1]), int(match[2])) != (position, position):
            return False
    return True


def check(passed: bool, **inputs: object) -> dict[str, object]:
    return {"passed": passed, "inputs": inputs}


def same_content(old_range: str, new_range: str, merges: list[str]) -> dict[str, object]:
    comparison = git_text("range-diff", "--no-color", old_range, new_range)
    old_patches, old_diffs = patches(old_range)
    new_patches, new_diffs = patches(new_range)
    same_patches = [entry["patch_id"] for entry in old_patches] == [
        entry["patch_id"] for entry in new_patches
    ]
    same_commit_diffs = old_diffs == new_diffs
    same_diff = git("diff", *DIFF, old_range.replace("..", "...")) == git(
        "diff", *DIFF, new_range.replace("..", "...")
    )
    new_head = new_range.partition("..")[2]
    dropped_merges = git_text("rev-list", "--merges", old_range, f"^{new_head}").splitlines()
    range_unchanged = unchanged_range(comparison, len(old_patches))
    return check(
        same_patches and same_commit_diffs and same_diff and range_unchanged and not dropped_merges,
        old_range=old_range,
        new_range=new_range,
        range_diff=comparison,
        old_patches=old_patches,
        new_patches=new_patches,
        added_merges=merges,
        dropped_merges=dropped_merges,
        same_patch_ids=same_patches,
        same_commit_diff_bytes=same_commit_diffs,
        same_diff_bytes=same_diff,
        unchanged_range_diff=range_unchanged,
    )


def is_ancestor(ancestor: str, descendant: str) -> bool:
    result = run(
        "git",
        "--no-optional-locks",
        "merge-base",
        "--is-ancestor",
        ancestor,
        descendant,
        env={**os.environ, "GIT_NO_LAZY_FETCH": "1"},
        allow_one=True,
    )
    return result.returncode == 0


def clean_merges(
    merges: list[str],
    scratch: Path,
    old_base: str,
    new_base: str,
    *,
    old_head: str,
    new_head: str,
    base_tip: str,
) -> dict[str, object]:
    forward = old_base != new_base and is_ancestor(old_base, new_base)
    reviewed_head_preserved = is_ancestor(old_head, new_head)
    results = []
    if merges:
        objects = scratch / "objects"
        objects.mkdir()
        original = git_text("rev-parse", "--path-format=absolute", "--git-path", "objects")
        env = {
            **os.environ,
            "GIT_NO_LAZY_FETCH": "1",
            "GIT_OBJECT_DIRECTORY": str(objects),
            "GIT_ALTERNATE_OBJECT_DIRECTORIES": json.dumps(original, ensure_ascii=False),
        }
        for commit in merges:
            tree, *parents = git_text("show", "-s", "--format=%T %P", commit).split()
            auto_tree = None
            exit_code = None
            history_issues = []
            if len(parents) == 2:
                first, second = parents
                if not is_ancestor(old_head, first):
                    history_issues.append("first parent does not descend from the reviewed head")
                if not is_ancestor(second, base_tip):
                    history_issues.append("second parent is outside the declared base history")
                if is_ancestor(second, first):
                    history_issues.append(
                        "redundant merge: second parent is already an ancestor of the first"
                    )
                result = run(
                    "git",
                    "--no-optional-locks",
                    "merge-tree",
                    "--write-tree",
                    *parents,
                    env=env,
                    allow_one=True,
                )
                exit_code = result.returncode
                auto_tree = os.fsdecode(result.stdout).splitlines()[0]
            else:
                history_issues.append("expected exactly two parents")
            results.append(
                {
                    "commit": commit,
                    "parents": parents,
                    "tree": tree,
                    "automatic_tree": auto_tree,
                    "exit_code": exit_code,
                    "history_issues": history_issues,
                    "matches": exit_code == 0 and tree == auto_tree,
                }
            )
    return check(
        forward
        and reviewed_head_preserved
        and bool(results)
        and all(entry["matches"] and not entry["history_issues"] for entry in results),
        merges=results,
        old_base=old_base,
        new_base=new_base,
        forward_base_move=forward,
        reviewed_head_preserved=reviewed_head_preserved,
    )


def protected(path: str) -> bool:
    relative = path.removeprefix("projects/yaarian/")
    return (
        path == "ship/critical_paths.txt"
        or relative.startswith(CRITICAL_AREAS)
        or any(part.startswith("lock-sites") for part in PurePosixPath(path).parts)
    )


def critical_globs() -> list[str]:
    return [
        line
        for raw in Path("ship/critical_paths.txt").read_text(encoding="utf-8").splitlines()
        if (line := raw.strip()) and not line.startswith("#")
    ]


def directories_overlap(left: PurePosixPath, right: PurePosixPath) -> bool:
    # Root-level files share the root directory with one another only.
    return left == right or (
        bool(left.parts and right.parts) and (left in right.parents or right in left.parents)
    )


def disjoint(old_base: str, new_base: str, pr_paths: list[str], globs: list[str]) -> dict[str, object]:
    base_paths = paths_changed(f"{old_base}..{new_base}")
    pr_dirs = {PurePosixPath(path).parent for path in pr_paths}
    pr_areas = [pattern for pattern in globs if any(fnmatchcase(path, pattern) for path in pr_paths)]
    overlaps = [
        path
        for path in base_paths
        if any(directories_overlap(PurePosixPath(path).parent, pr_dir) for pr_dir in pr_dirs)
        or any(fnmatchcase(path, pattern) for pattern in pr_areas)
    ]
    protected_paths = [path for path in base_paths if protected(path)]
    return check(
        not overlaps and not protected_paths,
        base_paths=base_paths,
        pr_paths=pr_paths,
        pr_critical_globs=pr_areas,
        overlapping_paths=overlaps,
        protected_paths=protected_paths,
    )


def ci(new_head: str, repo_args: list[str]) -> dict[str, object]:
    fields = "workflowDatabaseId,workflowName,databaseId,createdAt,status,conclusion,headSha"
    runs = json.loads(
        run(
            "gh", "run", "list", "--commit", new_head, "--limit", str(CI_LIMIT), "--json", fields, *repo_args
        ).stdout
    )
    if not isinstance(runs, list):
        raise ValueError("gh run list did not return an array")
    newest: dict[int, tuple[tuple[datetime, int], dict[str, object]]] = {}
    for entry in runs:
        if entry["headSha"] != new_head:
            raise ValueError("gh run list returned a different head")
        key = (datetime.fromisoformat(entry["createdAt"]), entry["databaseId"])
        workflow = entry["workflowDatabaseId"]
        if workflow not in newest or key > newest[workflow][0]:
            newest[workflow] = (key, entry)
    latest = [entry for _, entry in newest.values()]
    missing = sorted(REQUIRED_WORKFLOWS - {entry["workflowName"] for entry in latest})
    return check(
        len(runs) < CI_LIMIT
        and not missing
        and all(entry["status"] == "completed" and entry["conclusion"] == "success" for entry in latest),
        head=new_head,
        newest_by_workflow=latest,
        missing_workflows=missing,
        runs_read=len(runs),
        limit=CI_LIMIT,
    )


def originals(old_head: str, pr_paths: list[str], globs: list[str]) -> dict[str, object]:
    critical = [path for path in pr_paths if any(fnmatchcase(path, pattern) for pattern in globs)]
    matching = []
    newest: dict[str, tuple[tuple[datetime, str], dict[str, str | None]]] = {}
    for path in sorted(Path("ship/reviews").glob("*.json")):
        record = json.loads(path.read_text(encoding="utf-8"))
        reviewed_head = record["reviewed_head"]
        profile = record["reviewer"]["profile"]
        stamp = record["written_at"]
        verdict = record["verdict"]
        gate = record.get("gate")
        if (
            not isinstance(reviewed_head, str)
            or not re.fullmatch(r"[0-9a-f]{40}(?:[0-9a-f]{24})?", reviewed_head)
            or not isinstance(profile, str)
            or not profile.strip()
            or not isinstance(stamp, str)
            or verdict not in REVIEW_VERDICTS
            or gate not in (*REVIEW_VERDICTS, None)
        ):
            raise ValueError(f"{path}: invalid review record")
        written_at = datetime.fromisoformat(stamp)
        if written_at.tzinfo is None:
            raise ValueError(f"{path}: review timestamp has no timezone")
        if reviewed_head != old_head:
            continue
        key = (written_at, path.name)
        entry = {
            "path": path.as_posix(),
            "profile": profile,
            "written_at": stamp,
            "verdict": verdict,
            "gate": gate,
        }
        matching.append(entry)
        for role in ("review-astra-", "second-review-opus-"):
            if profile.startswith(role) and (role not in newest or key > newest[role][0]):
                newest[role] = (key, entry)

    required = ["review-astra-", "second-review-opus-"] if critical else ["review-astra-"]
    latest = {role: entry for role, (_, entry) in newest.items()}
    return check(
        all(
            role in latest and latest[role]["verdict"] == "PASS" and latest[role]["gate"] in ("PASS", None)
            for role in required
        )
        and not any("FAIL" in (entry["verdict"], entry["gate"]) for entry in matching),
        head=old_head,
        critical_paths=critical,
        matching_records=matching,
        newest_by_role=latest,
    )


def verify(args: argparse.Namespace) -> int:
    if args.record:
        if not Path("ship/restack-verify.promoted").is_file():
            raise ValueError("--record requires ship/restack-verify.promoted")
        raise ValueError("--record is unavailable in the shadow verifier")

    old_head, new_head = resolve_commit(args.old_head), resolve_commit(args.new_head)
    repo_args = ["--repo", args.repo] if args.repo else []
    pr = json.loads(
        run("gh", "pr", "view", str(args.pr), "--json", "baseRefName,headRefOid", *repo_args).stdout
    )
    if pr["headRefOid"] != new_head:
        raise ValueError("new head differs from the GitHub PR head")
    base_ref = f"refs/remotes/origin/{pr['baseRefName']}"
    base_tip = resolve_commit(base_ref)
    old_base, new_base = (git_text("merge-base", base_tip, head) for head in (old_head, new_head))
    old_range, new_range = f"{old_base}..{old_head}", f"{new_base}..{new_head}"
    merges = git_text("rev-list", "--merges", new_head, f"^{old_head}", f"^{base_tip}").splitlines()
    pr_paths = sorted(set(paths_changed(old_range)) | set(paths_changed(new_range)))
    globs = critical_globs()

    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=out) as directory:
        scratch = Path(directory)
        checks = {
            "same_pr_content": same_content(old_range, new_range, merges),
            "clean_merge": clean_merges(
                merges, scratch, old_base, new_base, old_head=old_head, new_head=new_head, base_tip=base_tip
            ),
            "disjoint_areas": disjoint(old_base, new_base, pr_paths, globs),
            "ci": ci(new_head, repo_args),
            "originals_valid": originals(old_head, pr_paths, globs),
        }
        first = next((name for name, result in checks.items() if not result["passed"]), None)
        evidence = {
            "pr": args.pr,
            "repo": args.repo,
            "base_ref": base_ref,
            "base_tip": base_tip,
            "old_head": old_head,
            "new_head": new_head,
            "old_base": old_base,
            "new_base": new_base,
            "eligible": first is None,
            "first_failing_rule": first,
            "checks": checks,
        }
        report = scratch / "evidence.json"
        report.write_text(json.dumps(evidence, indent=2) + "\n", encoding="utf-8")
        report.replace(out / f"pr{args.pr}-{new_head[:12]}.json")

    print("ELIGIBLE" if first is None else f"NOT_ELIGIBLE: {first}")
    return int(first is not None)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pr", type=int)
    parser.add_argument("old_head")
    parser.add_argument("new_head")
    parser.add_argument("--repo")
    parser.add_argument("--out", type=Path, default=Path("ship/reports/restack-verify"))
    parser.add_argument("--record", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.pr < 1:
        parser.error("pr must be a positive integer")
    try:
        return verify(args)
    except Exception as exc:
        print(f"NOT_ELIGIBLE: tool error ({' '.join(str(exc).splitlines())})")
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
