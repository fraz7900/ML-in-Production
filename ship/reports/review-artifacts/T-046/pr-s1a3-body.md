# T-046 S1a part 3: `classify` with the git facts (read only)

Branch `agent/T-046-s1a-classify` (head `e0bbec92`), stacked on part 2. Design: `docs/offload.md` revision 4 (`7bb03ffd`), sections
2, 3, 10, 11. CRITICAL task. Only the user merges it (`tools/yaarian-offload/`).

**Do not use a class file made with part 3 alone:** names, packages, protected names, processes, containers and links come in part 4.
Merge parts 1 to 4 together.

## What it adds
`classify --run RUN` starts `rules.py` in `bwrap` (system read only, no network, only `<state>/class` writable). Codes:
`not_registered`, `pointer`, `origin`, `changed`, `hidden`, `unpublished`, `open_pr`, `task_unknown`, `task_mismatch`, `not_finished`,
`idle`, `facts`. Exit 2 when the facts are partial, missing or old; 3 when a command fails; 64 on wrong arguments.

## Where the design could not be built as written
- Section 11's `bwrap` line also needs `--dev /dev`: without it `/dev/null` cannot be opened, and `git` needs it.

## Readings of the design (for the designer to correct in the note)
1. `format`, `run`, `tool_sha256`, `paths_sha256` are on `meta.json`, `clock.json` and `in_use.json`; the other facts files have the
   shape of the table in section 10.
2. An unreadable process of uid 1000 is listed (a warning) and does not make the facts partial.
3. `classify` checks with `git cat-file` whether `main` and the open heads are in the local copy.
4. A folder that git does not know, or whose pointer is wrong, gets no git checks: it is "never" already.

## Checks
- `bash scripts/check.sh` passes locally (Python 3.13). Not run on 3.11 or 3.12; GitHub checks do not start at the moment (D-308).
- The tests use real `git` on made-up repositories and hand-written facts. They were written with the code, not before it; the mutation
  checks in part 4 stand in for the red run.
- The `bwrap` tests run here. They skip with the reason written out where `bwrap` is missing or restricted.
- Size: 932 changed lines, well over the 500 asked for.
- No new package.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
