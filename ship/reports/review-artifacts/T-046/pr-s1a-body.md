# T-046 S1a part 1: `collect` reads the outside facts (read only)

Branch `agent/T-046-s1a-collect` (head `034e0d49`). Design: `docs/offload.md` revision 4 (`7bb03ffd`), sections 10 and 11.
CRITICAL task (it prepares deletion). Only the user merges it (`tools/yaarian-offload/`).

## What it does
`python3 -I tools/yaarian-offload/collect --paths FILE --state D` runs `git ls-remote`, `gh pr list` and `curl --head`, writes each answer
once into `D/facts/<run>/`, marks partial facts (exit 2) and stops on any failed or unreadable answer (exit 3). `meta.json` is written last.

**Part 1 alone is not enough to classify anything:** containers, processes and task events come in part 2. `classify` (later) must treat
a missing facts file as a missing fact.

## Nothing here can delete
Design test 19 reads every program file. **Its limit:** it knows lists of names and words and joined literals (`"r" + "m"`). It does not
follow variables, f-strings, `join` or `format`, or what another program does with its arguments. It stops mistakes, not intent.

## Readings of the design (for the designer to correct in the note)
1. `format`, `run`, `tool_sha256`, `paths_sha256` are on `meta.json`, `clock.json` and `in_use.json`. Section 10 says "every JSON file",
   but its own table makes `prs.json` raw, `containers.json` a list and `tasks.json` a map by task.
2. An unreadable process of uid 1000 is listed by number and does **not** make the facts partial (part 2).
3. Whether `main` and the heads of open pull requests are in the local copy is checked by `classify` with `git cat-file`: `collect` has no
   command for it.

## Choices the design left open
- Refusals beyond the design's list: an empty pull request list (`no_pull_requests`) and no `Date` header (`no_google_date`) are partial.
- `tool_sha256` in a checkout: every file in the tool folder except `paths.json`, `tests/` and `__pycache__`.

## Checks
- `bash scripts/check.sh` passes locally (Python 3.13). Not run on 3.11 or 3.12; GitHub checks do not start at the moment (D-308).
- `collect` has no `.py` ending, so the repository's `ruff` does not see it; I ran `ruff check` and `ruff format --check` on it by hand.
- It has met **stand-ins only**, never the real commands. The real run comes with `classify`.
- Size: 728 lines with tests and the path list, over the 500 accepted.
- No new package.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
