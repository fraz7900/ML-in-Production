# T-046 S1a (`collect` and `classify`, read only): first review at 4702a3cc

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Object: `8b8ba26e..4702a3cc`, `tools/yaarian-offload/`: about 1,050 lines of program and path list, 1,320 of tests, in four stacked parts (heads 034e0d49, b569aecb, e0bbec92, 4702a3cc) that are merged together by the user. The size is accepted (D-332). No pull request yet (GitHub checks are stopped for a billing reason; not a finding).
- Design: `git show 7bb03ffd:docs/offload.md`, sections 0, 2, 3, 7 (second bullet), 10, S1a in 11, the tests of section 5 named there. In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only): `ship/reports/review-artifacts/T-046/s1a-brief.md`, `s0-opus-r3-sentences.md`, `pr-s1a-body.md` to `pr-s1a4-body.md`; D-303, D-310, D-316, D-319, D-321, D-323, D-327, D-328, D-332, D-349 in `ship/decisions.md`; `docs/review-protocol.md` (`git show origin/main:<path>`).

## What it is for
It finds out which of the project's 556 work folders are finished. Today it only feeds a list that the user reads. If the user later wants more, folders will be uploaded and deleted because of what it says. **So the worst mistake is a folder called "cold" that is not.**

## Judge
1. **Wrongly cold:** build made-up folders and answers in which work that exists only here, a folder in use, a login file, a reused folder of another task, or an unfinished task is called cold. Odd names (line breaks, invalid UTF-8, capitals), links, nested repositories, `core.excludesFile`, `.git/info/exclude`, `assume-unchanged`, sparse checkouts, a detached HEAD, amended or stashed work, `refs/bisect`, a rebase in progress, a branch that was deleted or force-pushed on GitHub, a closed and unmerged pull request.
2. **Doubt:** each command that fails, hangs, answers nothing, half, or "BLOCKED"; an old or partial fact; a wrong clock: does every item get refused? Exit codes 0, 2, 3, 64.
3. **Harmless by construction:** nothing deletes, moves, uploads or overwrites; no shell; the sandbox (only `D/class` writable, no network, `--dev /dev`); git runs without its own configuration, hooks, fsmonitor or an index refresh that writes into the real folders. Do real folders stay byte-equal, their dates too? Can a hostile file name or git configuration inside a folder run something?
4. **Nothing secret in the output:** contents never; `docker inspect` shows passwords in its full output; paths from `/proc` of other programs.
5. **Test 19** (no deleting code): what does it miss? Do the other tests fail when their guard is taken out (samples)?
6. The places where the author read the design in their own way (the three of part 1 and 2; `--dev /dev`; named volumes as a limit): right?

Known: `unknown_ignored` also fires on package folders, and `detail` does not say which path belongs to which reason: both are changed in S1b. `hold.txt` does not exist yet and only warns.

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; made-up folders and copies only in this folder's git-ignored `data/`. **Do not run `collect` or `classify` on the real folders**; the author's real run is in `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-046-s1a-collect/data/real/` (read only). At most 2 workers, about a minute per run. Tests: `python3 -m pytest -q tools/yaarian-offload`.
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no `rm`. If a plain command is blocked, that step ends and goes under "not verified"; report the code.
- No commit, push, fetch, install, `sudo`, `rclone`, or write outside this folder. Leave the data of earlier agents alone. Nothing about this project goes to an outside service.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
