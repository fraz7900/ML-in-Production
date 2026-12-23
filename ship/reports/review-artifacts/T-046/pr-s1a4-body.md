# T-046 S1a part 4: the remaining codes (read only)

Branch `agent/T-046-s1a-codes` (head `4702a3cc`), stacked on part 3. Design: `docs/offload.md` revision 4 (`7bb03ffd`), section 3.
CRITICAL task. Only the user merges it (`tools/yaarian-offload/`).

## What it adds
`name`, `link_path`, `owner`, `mount`, `keep`, `hold`, `packages`, `protected`, `unknown_ignored`, `in_use`, `container`, `nested`,
`link_out`, `special_file`, `xattr`, `hard_link`, `read_error`, and the warnings.

## A limit that every list states
`container` cannot recognise a named volume that is bound to a folder. `docker inspect` of a container shows the volume's own path under
`/var/lib/docker/volumes/` in Docker's documented example, the documentation says nothing about a bound one, and `docker volume inspect`
is not one of the commands the design allows. Not tried on a machine.

## Readings of the design
- A package folder that git ignores is also `unknown_ignored` (its name is not in the list of section 3). Real run: 201 of the 202
  `unknown_ignored` items are also `packages`.
- Protected folder names apply to files too. A folder that holds a tracked file is not itself checked; what is untracked in it is.
- A missing `hold.txt` warns; one that exists and cannot be read stops the run.

## Checks
- `bash scripts/check.sh` passes locally (268 passed, 1 GPU test skipped; Python 3.13).
- Tests first: 47 of the new tests failed before the code.
- Mutation checks: 39 single guards broken one at a time in a copy; the first run left one alive (open pull request of the branch), a test
  was added, then none survived.
- One real run, read only: 556 items, 83 cold, 425 hot, 48 never, complete facts, 34 s.
- `ruff` of `check.sh` reaches `collect` and `classify` through the pre-commit hooks (both are executable with a Python shebang); a test
  holds that in place.
- No new package.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
