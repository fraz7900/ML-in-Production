# T-046 S1b: the list for the user, and S1a fix pass 1 (read only)

Branch `agent/T-046-s1b-report`, stacked on S1a part 4 (`4702a3cc`). Design: `docs/offload.md` at `7bb03ffd`, sections 3, 10, 11.
CRITICAL task. Only the user merges it (`tools/yaarian-offload/`). Nothing here can delete, move, upload or overwrite.

## S1b
- `report --run RUN` reads the class file of that run and writes `D/list/<run>.json` and `.txt`; it starts only `git ls-files`.
- Sizes are space on the disk (`512 * st_blocks`), each file counted once in the whole list. Folders that could be moved also get one
  fingerprint for each direct subfolder and one named `.`.
- The `.txt` opens with one page in plain English; details follow.
- Changes to S1a asked for by the brief (first commit): `detail` is one list per reason; `unknown_ignored` no longer fires inside a
  package folder.

## S1a fix pass 1 (fresh Opus review at `4702a3cc`: FAIL, 2 MAJOR, 9 MINOR)
The reproductions went in first, as failing tests.

| Finding | Change |
|---|---|
| 101 | new code `in_progress` for any of the eight traces of an unfinished git operation |
| 102 | a file that `ls-files` does not name and `git status` does not name is `hidden`; a gitlink is `nested` |
| 103 | `--no-replace-objects`, three fixed settings; `core.worktree` or a filter in the repository's settings stops the run |
| 104 | a pull request finishes a folder only if HEAD is its head commit or an ancestor of it |
| 105 | a folder with `HEAD`, `objects` and `refs` is `nested` |
| 106 | a locked worktree is `hold`; a fresh untracked or ignored file is `idle` |
| 107 | a branch without a commit gives that one folder `unpublished` |
| 108 | sandbox with its own processes and session, and an empty `/tmp` where nothing needed lies there |
| 109 | test 19 works from lists of what is allowed, and fails for a file of an unknown kind |
| 110 | a test for every guard that had none |
| 111 | every known limit in the output; unreadable processes of this user with their program's name |

Three older tests commit after the merged pull request; because of 104 they now expect `not_finished` as well (two of them), or set
the pull request's head to the new commit (one). No test was removed.

## Sentences for the design
- Section 10, `detail`: `detail:{code:[path]}, detail_left_out:{code:number}`; each list holds at most 50 names.
- Section 10, list: adds `measure`, `shared_bytes`, `github_bytes` for each item, and `owner` for an item that is no working copy.
- Section 10, `in_use.json`: adds `own_unreadable_names`, in the order of `own_unreadable`.
- Outside commands: `report` uses `G ls-files -z`; `classify` uses `G config --list --name-only -z` and `ls-files -v -s -z`;
  `rev-parse -q --verify HEAD` may end with 1.
- `G` adds `--no-replace-objects -c core.trustCtime=true -c core.checkStat=default -c core.ignoreCase=false`.
- The bwrap line adds `--dev /dev --proc /proc --unshare-pid --new-session`, and `--tmpfs /tmp` where possible.
- `unknown_ignored`: an ignored path not inside a package folder, of which no part is a listed name.
- `hidden`: also a file on disk that neither `ls-files` nor `git status` names. `nested`: also a gitlink or a bare repository.
- New code `in_progress`. `hold`: also a locked worktree. `idle`: also an untracked or ignored file younger than 48 hours, outside
  packages and tool caches (`__pycache__ .pytest_cache .hypothesis .ruff_cache .mypy_cache .coverage`); that time then counts as
  `last_use`. File dates stay no proof of quiet, only a sign of use.
- `not_finished`: a pull request found by the branch name counts only if HEAD is its `headRefOid` or an ancestor of it.

## Checks
- `bash scripts/check.sh`: exit 0, 381 passed, 1 GPU test skipped (Python 3.13; not run on 3.11 or 3.12). Tool tests: 298.
- Taking each of 46 guards out of a copy of the tool turns a test red.
- No new package.

## Real run, read only, with the repaired rules (run `20261223t122802z`)
- `collect` and `classify` (40 s) exit 0, complete facts; `report` exit 0 in 9 min 26 s, almost all of it waiting for the disk.
- 556 items: 83 movable, the same 83 names as with the rules before the fixes. 169.81 GB in all, 158.92 GB of it installed packages,
  521.40 MB movable, 285.77 MB of that on GitHub already.
- The new rules changed 3 held folders (104: one more `not_finished`; 106: two more `idle`); no `in_progress`, `hidden` or lock today.

## Known gaps
- A finished, pushed commit of another task checked out detached still counts as finished (second half of F-104 as the reviewer
  wrote it); everything in it is on GitHub.
- git compares the change time of a file to the second: a rewrite of equal size within that second, with the old date restored, is
  not seen.
- `report` itself does not run inside bwrap; it starts only `git ls-files`.
- Size: S1b is about 790 changed lines against about 350 planned; the fix pass about 930 more, about 700 of them tests.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
