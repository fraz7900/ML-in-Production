# T-046 S1a part 2: `collect` reads containers, processes and task events (read only)

Branch `agent/T-046-s1a-collect2`, stacked on `agent/T-046-s1a-collect` (part 1). Merge part 1 first. Design: `docs/offload.md`
revision 4 (`7bb03ffd`), section 10. CRITICAL task. Only the user merges it (`tools/yaarian-offload/`).

## What it adds
- Containers: `docker ps` and `docker inspect` with the fixed format. Kept are mounts at, below or above the root, and the compose folder
  at or below it. A container that vanishes between the two calls is asked for once more, then the facts are partial.
- `/proc`: working folder, open files and mapped files below the root.
- `ship/events.jsonl`: the newest of `accept`, `reject`, `block`, `task_start` per task. An unreadable line or file makes the facts partial.

## Readings of the design (for the designer to correct in the note)
1. `format`, `run`, `tool_sha256`, `paths_sha256` are on `meta.json`, `clock.json` and `in_use.json`; `prs.json`, `containers.json` and
   `tasks.json` have the shape of the table in section 10.
2. An unreadable process of uid 1000 is listed by number and does **not** make the facts partial. On this machine `systemd --user` and
   `(sd-pam)` are always unreadable, so "partial" would refuse every item on every run.
3. Whether `main` and the heads of open pull requests are in the local copy is checked by `classify` with `git cat-file`.
4. "If a container vanishes between the two calls, both are repeated once" is an exception to "any other exit code stops the run".

## Not seen or not verified
- A named Docker volume that is bound to a worktree would show only its path under `/var/lib/docker`, so it is not seen (from how Docker
  describes volumes; not tried).
- How mount paths look when Docker Desktop runs the containers is not checked.
- It has met **stand-ins only**, never the real commands, `/proc` excepted (one test starts the program as it will run).

## Checks
- `bash scripts/check.sh` passes locally (159 passed, 1 GPU test skipped; Python 3.13). Not run on 3.11 or 3.12.
- No new package.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
