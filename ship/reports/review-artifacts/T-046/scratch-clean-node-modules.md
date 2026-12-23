# Proposed change to `agent-scratch-clean`: an agent's own installed packages (D-316)

For the operator. The tool is `~/projects/paseo-ml-ship/ops/agent_scratch_clean.py` (linked as `~/.local/bin/agent-scratch-clean`). Agents of the Yaarian project may not edit it, so this is a proposal only. Nothing here was applied or run.

## Why
The user allowed (D-316): an agent may remove the installed packages (`node_modules`) of its OWN worktree when its task is finished, through this tool. Today the tool refuses: a dry run on `projects/yaarian/node_modules` answers "path is outside allowed scratch locations" (exit 1). Only `data/<name>` and `.review-scratch` are allowed.

## The change
In `_assess`, one more allowed form: the path is EXACTLY one of these folders, not something inside or above it:
- `projects/yaarian/node_modules`
- `projects/yaarian/apps/<name>/node_modules`, `projects/yaarian/packages/<name>/node_modules`, `projects/yaarian/services/<name>/node_modules`

```python
WORKSPACE_GROUPS = frozenset({"apps", "packages", "services"})


def _is_installed_packages(parts: tuple[str, ...]) -> bool:
    """Exactly a node_modules folder that `npm ci` makes in projects/yaarian or one of its workspaces."""
    if parts[:2] != ("projects", "yaarian") or parts[-1] != "node_modules":
        return False
    middle = parts[2:-1]
    return not middle or (len(middle) == 2 and middle[0] in WORKSPACE_GROUPS and middle[1] != "node_modules")
```

```python
    if not ((relative_parts[0] == "data" and len(relative_parts) >= 2)
            or relative_parts[0] == ".review-scratch"
            or _is_installed_packages(relative_parts)):
        raise Refused("path is outside allowed scratch locations")
```

Everything else stays: own worktree only, no link, one file system, ignored by git, no tracked file, the log entry, `--dry-run`.

## Two guards that only matter for this form
1. **Real folder.** `_path_safety` already refuses a link. The entries INSIDE `node_modules` include links to `packages/shared` and the other workspaces. `shutil.rmtree` removes such a link and does not follow it; a test must show that the source folder behind it is untouched.
2. **Not in use.** Refuse when a process of this user, other than the tool and the processes above it, has its working folder or an open file inside the worktree. Otherwise a second agent's running tests would break. If that is too much, leave it out: the damage is a failed test run and ten seconds of `npm ci`.

## Tests (made-up worktree, never a real one)
- Each of the four allowed forms is removed; the workspace sources behind the links are unchanged.
- Refused: `projects/yaarian`, `projects/yaarian/apps`, `projects/yaarian/node_modules/zod`, `projects/other/node_modules`, `node_modules` at the top, `projects/yaarian/apps/a/b/node_modules`, `projects/yaarian/apps/node_modules`, a link named `node_modules`, a `node_modules` with a tracked file, another agent's worktree, a path with `..`.
- `--dry-run` removes nothing and prints the size.
- `data/<name>` and `.review-scratch` behave as before.

## After the change
The orchestrator adds one line to every brief: as the last step, after the evidence is saved, a dry run and then
`agent-scratch-clean projects/yaarian/node_modules projects/yaarian/apps/mobile/node_modules projects/yaarian/services/backend/node_modules projects/yaarian/packages/shared/node_modules`.
Not for the fixed set of review folders (D-312) while they are in use for the next review.
Until then no agent removes packages, and no other way of deleting is used.
