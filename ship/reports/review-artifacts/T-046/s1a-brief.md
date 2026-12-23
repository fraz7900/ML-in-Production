# T-046 S1a: `collect` and `classify` (read only)

**Read-back first (D-283).** Answer five lines, then STOP until the orchestrator replies:
goal; the larger feature; what must not be touched; what depends on this; what you do not know.

- Branch `agent/T-046-s1a-collect` from `origin/main`, in your own new folder. You need no `npm ci` and no new package.
- Design: `git show 7bb03ffd:docs/offload.md` (revision 4). For you: sections 0, 2, 3, 7 (second bullet), 10, and the S1a row of 11; the tests of section 5 named in that row. Section 14 only explains.
- Spec: `git show origin/main:tasks/T-046.md`. Rules: `PROJECT.md`, `docs/project-map.md`.

## What it is for
Finished work folders shall one day move to the user's Google Drive by themselves. S1a only finds out which folders are finished and which are not, and why. The next slice (S1b) makes the first list for the user from it. Later slices upload and delete because of what S1a says, so **"in doubt: refuse" is the whole point.**

## Build
`tools/yaarian-offload/`, Python 3 standard library only, started with `python3 -I`: `collect`, `classify`, `rules.py`, `paths.json`, tests in `tests/`. About 400 lines with tests; if it becomes clearly more, stop and tell me how you would cut it.
1. `collect` runs exactly the commands of section 10, reads `/proc` and `ship/events.jsonl`, and writes `D/facts/<run>/`.
2. `classify --run RUN` starts `rules.py` inside `bwrap` as section 11 says, with only `D/class` writable and no network, and writes `D/class/<run>.json` with ALL reasons for each item.
3. Exit codes 0, 2, 3, 64. Every program takes `--paths FILE` and `--state D`.
4. `paths.json`: `drive_folder_id` is null; `keep` holds the ten names of D-321 (in `ship/decisions.md` of the main checkout).

## Tests first (red, then green), on made-up folders and with stand-ins for the commands
- One test for each code of sections 2 and 3, and one item with two reasons that shows both.
- Each line about partial facts in section 10: every item gets `facts`.
- Numbers 9 (facts), 11, 12, 13, 18 and 19 of section 5, and the special cases in the S1a row.
- All made-up files are unchanged afterwards (names, sizes, times, content).
- They run with `python3 -m pytest -q tools/yaarian-offload` and in `bash scripts/check.sh`. If `bwrap` is missing on GitHub's machine, that test may be skipped there with the reason written out; tell me.

## Limits
- **Nothing here can delete, move, upload or overwrite.** No `rclone`, no login file opened, no shell. The names of possibly secret files may appear in the output, their contents never.
- During the tests the real folders are not read. After the tests are green: one real run of `collect` and `classify`, with `--state` in your own folder under `data/`. It only reads. Tell me the counts for each code and compare them with section 1 of the design; explain differences.
- Do not touch the ten review folders, other agents' folders, the main checkout, `~/.local`, `/opt`, `/etc` or a timer.
- A command that dcg blocks: do not work around it; report the code and the command, and wait. No `sudo`, no `git fetch`, no install. Delete only your own scratch, with `agent-scratch-clean`.
- Nobody pushes to `main`. Push your branch once, when everything is green (WIP commits stay local unless I ask). Open NO pull request (GitHub starts no checks at the moment, D-308); put its text into `data/pr-s1a-body.md`. The user merges it (it lies in `tools/yaarian-offload/`).

Finish with a short message: head, number of lines, what each test proves, the real counts, and everything the design left open.
