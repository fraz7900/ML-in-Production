"""F-T-012-621 reproduction (Opus second review, PR #127 round 1).

D-012 (human-approved, 2026-12-18) item 2: "Upload $RUNNER_TEMP/compose.log with actions/upload-artifact,
pinned to a commit SHA like the other actions, and only on failure (or always; implementer's choice)."

Checks that the yaarian workflow's job still uploads compose.log with a SHA-pinned actions/upload-artifact step
that runs on failure. Usage (from the repo root):
  git show origin/main:.github/workflows/yaarian.yml | python3 -I THIS_FILE -   # exit 0 (D-012 kept)
  git show 2f1bb9c:.github/workflows/yaarian.yml     | python3 -I THIS_FILE -   # exit 1 (D-012 dropped)
"""

import re
import sys

import yaml


def uploads_compose_log(workflow: dict) -> bool:
    for job in workflow.get("jobs", {}).values():
        for step in job.get("steps", []):
            uses = step.get("uses", "")
            if not re.fullmatch(r"actions/upload-artifact@[0-9a-f]{40}", uses):
                continue
            path = str(step.get("with", {}).get("path", ""))
            cond = str(step.get("if", ""))
            if "compose.log" in path and ("always()" in cond or "failure()" in cond):
                return True
    return False


def main() -> int:
    source = sys.stdin if sys.argv[1:] == ["-"] else open(sys.argv[1], encoding="utf-8")
    workflow = yaml.safe_load(source)
    if uploads_compose_log(workflow):
        print("OK: compose.log is uploaded with a SHA-pinned actions/upload-artifact step on failure (D-012 item 2)")
        return 0
    print("FAIL: no SHA-pinned actions/upload-artifact step uploads compose.log on failure (D-012 item 2 dropped)")
    return 1


if __name__ == "__main__":
    sys.exit(main())
