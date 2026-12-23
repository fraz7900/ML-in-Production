# Quick relief: remove installed packages from finished worktrees

For the user to decide. **Nothing has been deleted, and the deleting command was never run.** Lists made 2026-12-23; they stop working on **Dec 24, 02:48 EST**.
This is an exception to guarantee 2 of T-046 (no deletion without a copy on Drive), so only your own yes counts, for these exact lists.

## What you would get
| | Folders | Worktrees | Frees inside WSL |
|---|---|---|---|
| **List 1:** pull request merged (#116, #117, #132, #133, #134, #135, #137, #139, #141, #142, #146) | 90 | 29 | **23.79 GiB** |
| **List 2:** review and design worktrees, never had a pull request | 76 | 26 | **20.55 GiB** |
| Both | 166 | 55 | **44.35 GiB** |

- Only `node_modules` folders go. Source files, `data/`, branches and the worktrees themselves stay.
- **It buys little time:** at best about one day at last week's pace of 38 GiB a day, and **D: gets the space back only after a compaction**.
- **Corrected at 03:01:** do not count on the WSL disk file to stop growing by itself. During my tests it grew by 6.2 GiB while about 47 GiB was free inside it. How much freed space Linux reuses is not known.
  So this deletion is worth it together with a compaction, much less alone.
- No file is hard-linked, so nothing is counted twice.

**Recommendation: yes to both lists.** The proof below is strong, and a mistake costs one `npm ci`.

## Which worktrees are on the lists
All of these hold: no changed or untracked file; HEAD and every commit in the worktree's own git log are on GitHub; not used in git for 48 hours; no open or parked pull request for its commit, branch **or task**; no process,
container or Paseo agent in it (33 agents checked, answers complete); not `t-022*`; no repository inside.

Not on the lists, for later (sizes from 02:07, `node_modules` only):
- **47.4 GiB in worktrees whose task still has an open pull request.** Of that, T-028 holds 25.4 (#74, #169), T-029 7.7 (#115, a design draft untouched since Dec 20) and T-020 2.5 (#167, parked). Closing or
  settling those four would free the next 35 GiB. That is your or the orchestrator's decision.
- 28.8 GiB in worktrees used in the last 48 hours. Most of it can follow in two days.
- 19.4 GiB belongs directly to open pull requests: leave it. 11.5 GiB is in worktrees with changes, unpublished commits or both: leave it.

## Proof that they can be rebuilt
| Check, on every folder | Result | How sure |
|---|---|---|
| `package-lock.json` on disk is the committed one, and the commit is on GitHub | all 166 pass | certain (same SHA-256) |
| Installed packages have the path, version and integrity of that lockfile (npm's own install record) | all pass | certain for the record; the next two rows check the files |
| No file changed after the install, by modification time **and** by `ctime` | all pass; only test caches (`.vite`, `.vitest-cache`, about 3,600 small files) are newer | high: ordinary tools cannot set `ctime` back. A change in the first 5 seconds after the install would be missed |
| Each package has the same file names, sizes and executable bits as in the other installs (74,043 package folders in 56 worktrees) | no difference | high: a hand-made fix would stand out |
| The packages can still be had | 1,137 package archives are named; the npm cache on this computer has all that Linux needs. Missing are 97 optional ones for other systems | high while `~/.npm` stays. Do not clear it before |

The checker was tested on 16 made-up cases (edited file, edited with the old date put back, added file, new commit, running process, link, old list and others): all as expected.
Three folders were refused in the first full run because my own checks ran side by side there. Alone, all three pass.

## If the answer is wrong
- **Lost for good:** something a person put into a package folder by hand. The checks found nothing like that. The test caches go too; they are rebuilt by the next test run.
- **Everything else** comes back with `npm ci` in `projects/yaarian` of that worktree. The files took 11 seconds to write in the median and 21 at most. npm's own work before that is not included, and I did not
  run a rebuild, so expect somewhat more.
- Three worktrees (`t-030-s3a-r2-astra`, `t-030-s5b-review-astra`, `t-030-s6b-review-astra`) had only part of the packages. `npm ci` there installs all of them.
- An interruption is harmless: a half-removed folder is refused on the next run, and `npm ci` repairs it.

## What I could not check
- That the registry still serves every package, if the npm cache is lost.
- File **contents**: I compared names, sizes and dates, not bytes.
- Open files of other users' processes (42 processes, for example inside containers). Containers were checked by their folder names instead.
- Whether an agent starts in one of these worktrees after the list was made. Its tests would fail until `npm ci`. The orchestrator should start none there meanwhile.
- How much the WSL disk file still grows after the deletion (see the correction above).

## The command, for your own terminal
**1. Check that the lists and the checker are the ones described here.** All three lines must say `OK`:
```bash
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-046-offload
sha256sum -c <<'EOF'
9a0660889096bc60c94342ccd85194f2773ab397841939331310979ce49d42fa  data/quick-relief-1.json
6f19333e4d82622ccbda95251af94631e55d23012d731fb611842dbc22baee4d  data/quick-relief-2.json
2bd3b83e01c3a0589294644b32283b6c35db660cac3b7266fa9c65dbdb63ddd5  data/quick-relief-check.py
EOF
```
**2. Look first.** This removes nothing; it prints what would be removed:
```bash
LIST=data/quick-relief-1.json
python3 -c 'import json,sys; [print(r["folder"]) for r in json.load(open(sys.argv[1]))["folders"]]' "$LIST" |
while IFS= read -r folder; do
  python3 -I data/quick-relief-check.py "$LIST" "$folder" && echo "would remove $folder"
done
```
**3. Remove.** The same, but each folder is removed right after its own check has passed. A line that starts with `LEFT` means that folder stays, with the reason:
```bash
LIST=data/quick-relief-1.json
python3 -c 'import json,sys; [print(r["folder"]) for r in json.load(open(sys.argv[1]))["folders"]]' "$LIST" |
while IFS= read -r folder; do
  python3 -I data/quick-relief-check.py "$LIST" "$folder" && rm -rf --one-file-system -- "$folder"
done
df -h /
```
For list 2, write `quick-relief-2.json` in the first line. The check of each folder looks again at: on the list, list younger than 24 hours, exact path shape, not a link, your own folder, same commit, nothing changed in git,
git not used since, lockfile, install record, no process, no other disk, no repository inside, no file newer than the install. The open pull requests and Paseo's agents are **not** looked up again.
I ran step 2's checks one by one, but not the loops of steps 2 and 3.

## List 1: pull request merged (90 folders, 29 worktrees, 23.79 GiB)

| GiB | Folder | Pull request |
|---|---|---|
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-1601-r2-astra/projects/yaarian/apps/mobile/node_modules` | #146 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-1601-r2-astra/projects/yaarian/services/backend/node_modules` | #146 |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-1601-r2-astra/projects/yaarian/node_modules` | #146 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-1601-r2-opus-c/projects/yaarian/apps/mobile/node_modules` | #146 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-1601-r2-opus-c/projects/yaarian/services/backend/node_modules` | #146 |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-1601-r2-opus-c/projects/yaarian/node_modules` | #146 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-flake-1221/projects/yaarian/apps/mobile/node_modules` | #146 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-flake-1221/projects/yaarian/services/backend/node_modules` | #146 |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-flake-1221/projects/yaarian/node_modules` | #146 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-pr116-astra/projects/yaarian/apps/mobile/node_modules` | #116 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-pr116-astra/projects/yaarian/services/backend/node_modules` | #116 |
| 0.845 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-pr116-astra/projects/yaarian/node_modules` | #116 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-pr116-opus/projects/yaarian/apps/mobile/node_modules` | #116 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-pr116-opus/projects/yaarian/services/backend/node_modules` | #116 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-pr116-opus/projects/yaarian/packages/shared/node_modules` | #116 |
| 0.845 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-pr116-opus/projects/yaarian/node_modules` | #116 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-pr117-astra/projects/yaarian/apps/mobile/node_modules` | #117 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-pr117-astra/projects/yaarian/packages/shared/node_modules` | #117 |
| 0.843 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-pr117-astra/projects/yaarian/node_modules` | #117 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s1-contract/projects/yaarian/apps/mobile/node_modules` | #117 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s1-contract/projects/yaarian/packages/shared/node_modules` | #117 |
| 0.843 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s1-contract/projects/yaarian/node_modules` | #117 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s2/projects/yaarian/apps/mobile/node_modules` | #116 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s2/projects/yaarian/services/backend/node_modules` | #116 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s2/projects/yaarian/packages/shared/node_modules` | #116 |
| 0.845 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s2/projects/yaarian/node_modules` | #116 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3/projects/yaarian/apps/mobile/node_modules` | #135 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3/projects/yaarian/services/backend/node_modules` | #135 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3/projects/yaarian/packages/shared/node_modules` | #135 |
| 0.846 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3/projects/yaarian/node_modules` | #135 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3a-r2-astra/projects/yaarian/services/backend/node_modules` | #134 |
| 0.145 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3a-r2-astra/projects/yaarian/node_modules` | #134 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3a-r2-opus/projects/yaarian/apps/mobile/node_modules` | #134 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3a-r2-opus/projects/yaarian/services/backend/node_modules` | #134 |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3a-r2-opus/projects/yaarian/node_modules` | #134 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3b-r2-astra/projects/yaarian/apps/mobile/node_modules` | #135 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3b-r2-astra/projects/yaarian/services/backend/node_modules` | #135 |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3b-r2-astra/projects/yaarian/node_modules` | #135 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3b-r2-opus/projects/yaarian/apps/mobile/node_modules` | #135 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3b-r2-opus/projects/yaarian/services/backend/node_modules` | #135 |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3b-r2-opus/projects/yaarian/node_modules` | #135 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s4/projects/yaarian/apps/mobile/node_modules` | #133 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s4/projects/yaarian/services/backend/node_modules` | #133 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s4/projects/yaarian/packages/shared/node_modules` | #133 |
| 0.846 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s4/projects/yaarian/node_modules` | #133 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s4a-review-astra-2/projects/yaarian/apps/mobile/node_modules` | #132 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s4a-review-astra-2/projects/yaarian/services/backend/node_modules` | #132 |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s4a-review-astra-2/projects/yaarian/node_modules` | #132 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s4a-review-opus/projects/yaarian/apps/mobile/node_modules` | #132 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s4a-review-opus/projects/yaarian/services/backend/node_modules` | #132 |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s4a-review-opus/projects/yaarian/node_modules` | #132 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s4b-review-astra/projects/yaarian/apps/mobile/node_modules` | #133 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s4b-review-astra/projects/yaarian/services/backend/node_modules` | #133 |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s4b-review-astra/projects/yaarian/node_modules` | #133 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s4b-review-opus/projects/yaarian/apps/mobile/node_modules` | #133 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s4b-review-opus/projects/yaarian/services/backend/node_modules` | #133 |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s4b-review-opus/projects/yaarian/node_modules` | #133 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5/projects/yaarian/apps/mobile/node_modules` | #139 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5/projects/yaarian/services/backend/node_modules` | #139 |
| 0.847 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5/projects/yaarian/node_modules` | #139 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5a-r2-astra/projects/yaarian/apps/mobile/node_modules` | #137 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5a-r2-astra/projects/yaarian/services/backend/node_modules` | #137 |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5a-r2-astra/projects/yaarian/node_modules` | #137 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5a-r2-opus/projects/yaarian/apps/mobile/node_modules` | #137 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5a-r2-opus/projects/yaarian/services/backend/node_modules` | #137 |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5a-r2-opus/projects/yaarian/node_modules` | #137 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-confirm-astra/projects/yaarian/apps/mobile/node_modules` | #139 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-confirm-astra/projects/yaarian/services/backend/node_modules` | #139 |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-confirm-astra/projects/yaarian/node_modules` | #139 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-r4-astra/projects/yaarian/apps/mobile/node_modules` | #139 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-r4-astra/projects/yaarian/services/backend/node_modules` | #139 |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-r4-astra/projects/yaarian/node_modules` | #139 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-r4-opus/projects/yaarian/apps/mobile/node_modules` | #139 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-r4-opus/projects/yaarian/services/backend/node_modules` | #139 |
| 0.845 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-r4-opus/projects/yaarian/node_modules` | #139 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6/projects/yaarian/apps/mobile/node_modules` | #142 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6/projects/yaarian/services/backend/node_modules` | #142 |
| 0.848 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6/projects/yaarian/node_modules` | #142 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-restack-astra/projects/yaarian/apps/mobile/node_modules` | #141 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-restack-astra/projects/yaarian/services/backend/node_modules` | #141 |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-restack-astra/projects/yaarian/node_modules` | #141 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-restack-opus/projects/yaarian/apps/mobile/node_modules` | #141 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-restack-opus/projects/yaarian/services/backend/node_modules` | #141 |
| 0.845 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-restack-opus/projects/yaarian/node_modules` | #141 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6b-restack-astra/projects/yaarian/apps/mobile/node_modules` | #142 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6b-restack-astra/projects/yaarian/services/backend/node_modules` | #142 |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6b-restack-astra/projects/yaarian/node_modules` | #142 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6b-restack-opus/projects/yaarian/apps/mobile/node_modules` | #142 |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6b-restack-opus/projects/yaarian/services/backend/node_modules` | #142 |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6b-restack-opus/projects/yaarian/node_modules` | #142 |

## List 2: review and design worktrees without a pull request (76 folders, 26 worktrees, 20.55 GiB)

| GiB | Folder | Pull request |
|---|---|---|
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-019-1f-d169-astra/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-019-1f-d169-astra/projects/yaarian/services/backend/node_modules` | none |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-019-1f-d169-astra/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-019-1f-d169-opus/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-019-1f-d169-opus/projects/yaarian/services/backend/node_modules` | none |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-019-1f-d169-opus/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-1601-review-astra/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-1601-review-astra/projects/yaarian/services/backend/node_modules` | none |
| 0.845 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-1601-review-astra/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-1601-review-opus/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-1601-review-opus/projects/yaarian/services/backend/node_modules` | none |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-1601-review-opus/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3a-review-astra/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3a-review-astra/projects/yaarian/services/backend/node_modules` | none |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3a-review-astra/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3a-review-opus/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3a-review-opus/projects/yaarian/services/backend/node_modules` | none |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3a-review-opus/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3b-review-astra/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3b-review-astra/projects/yaarian/services/backend/node_modules` | none |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3b-review-astra/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3b-review-opus/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3b-review-opus/projects/yaarian/services/backend/node_modules` | none |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s3b-review-opus/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5a-review-astra/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5a-review-astra/projects/yaarian/services/backend/node_modules` | none |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5a-review-astra/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5a-review-opus/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5a-review-opus/projects/yaarian/services/backend/node_modules` | none |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5a-review-opus/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-r2-astra/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-r2-astra/projects/yaarian/services/backend/node_modules` | none |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-r2-astra/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-r2-opus/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-r2-opus/projects/yaarian/services/backend/node_modules` | none |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-r2-opus/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-r3-opus/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-r3-opus/projects/yaarian/services/backend/node_modules` | none |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-r3-opus/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-review-astra/projects/yaarian/services/backend/node_modules` | none |
| 0.145 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-review-astra/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-review-opus/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-review-opus/projects/yaarian/services/backend/node_modules` | none |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s5b-review-opus/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-confirm-astra/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-confirm-astra/projects/yaarian/services/backend/node_modules` | none |
| 0.845 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-confirm-astra/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-r2-astra/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-r2-astra/projects/yaarian/services/backend/node_modules` | none |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-r2-astra/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-r2-opus/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-r2-opus/projects/yaarian/services/backend/node_modules` | none |
| 0.845 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-r2-opus/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-r3-astra/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-r3-astra/projects/yaarian/services/backend/node_modules` | none |
| 0.845 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-r3-astra/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-r3-opus/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-r3-opus/projects/yaarian/services/backend/node_modules` | none |
| 0.845 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-r3-opus/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-review-astra/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-review-astra/projects/yaarian/services/backend/node_modules` | none |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-review-astra/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-review-opus/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-review-opus/projects/yaarian/services/backend/node_modules` | none |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6a-review-opus/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6b-r2-astra/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6b-r2-astra/projects/yaarian/services/backend/node_modules` | none |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6b-r2-astra/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6b-r2-opus/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6b-r2-opus/projects/yaarian/services/backend/node_modules` | none |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6b-r2-opus/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6b-review-astra/projects/yaarian/services/backend/node_modules` | none |
| 0.145 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6b-review-astra/projects/yaarian/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6b-review-opus/projects/yaarian/apps/mobile/node_modules` | none |
| 0.000 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6b-review-opus/projects/yaarian/services/backend/node_modules` | none |
| 0.844 | `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-s6b-review-opus/projects/yaarian/node_modules` | none |
