# T-046 design note: moving finished work to Google Drive (S0, revision 3)

Basis: `tasks/T-046.md` (its guarantees are G1 to G8 here), D-303, D-316, D-319, and two reviews (section 14). Measured 2026-12-23, 02:03 to 03:50 EST, read only. 1 GiB = 1.074 GB.

**Decided since revision 1.** D-306: work starts early, claude3 writes the code; its "installed packages are archived too" is **replaced by D-319: they are never packed**. D-310: the cleaner's protection list has our folders.
D-312: a fixed set of review folders. D-316: the whole tool is built; agents may remove their own `node_modules`; the list after S1 is only **shown**, and the yes that counts is typed at the deletion.
D-319: also only compared files are deleted, real runs only by the installed copy, little free space starts a run at once.

## 0. In short
1. **One kind of item: a whole finished worktree without installed packages.** A worktree that still holds packages is refused and listed with its size.
2. **Listing, packing and checking run by themselves. Deleting never does.** The human starts it in their own terminal, for one exact list.
3. **The delete command trusts no marker:** it reads the Drive copy again, compares it with the disk, and deletes exactly the names it compared. Git is never called to finish.
4. **When in doubt the folder stays**, and the report says why. An error, an empty answer or a partial answer is doubt.

## 1. Facts
| What | Value | Command |
|---|---|---|
| Free on D:; WSL disk file; used in WSL | 323 GiB; 613 GiB; 560 GiB | `df -B1`, `stat -c %s /mnt/d/WSL/Ubuntu/ext4.vhdx` |
| Worktrees in the project's folder | 554, all registered with git | `git worktree list --porcelain` |
| All worktrees and checkouts | 168.8 GiB, of it `node_modules` 151.5 GiB | own `lstat` scan |

**The 554 by the rules of section 3** (first match wins): changed or untracked 21; unpublished 27; open pull request for the commit or branch 30; open for the task 175; used in the last 48 hours 46; `t-022*` 4;
`node_modules` 56; only another package folder 4; unpublished commits in the own git log 3; protected name 3; branch and folder name different tasks 4; no task number 6; `not_finished` 91 (0.6 GiB).
**Cold today: 84 worktrees, 2.3 GiB.** Of the 91, 32 belong to an accepted task and become cold as its 7 days end; 59 belong to a task that is not accepted.
**Dates.** The first deletion comes at the earliest 9 days after the installed tool first runs (2 days quiet, 7 days held). **This tool does not rescue this round**; what helps now is fewer package copies and a compaction (section 9).

## 2. The path list
One root: `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/`. An item is a **direct child** of it with a name of `[a-z0-9-]` only. All must hold, else it is refused:
1. `git worktree list` of `/home/fraz79/projects/paseo-trial-repo` names it (`not_registered`). Its `.git` is a plain file that points to that repository's `.git/worktrees/<entry>`, whose `gitdir` points back (`pointer`).
2. The main repository's `origin` is `https://github.com/fraz7900/ML-in-Production.git` (`origin`).
3. `realpath` equals the path, the owner is uid 1000 (`link_path`, `owner`). Every folder inside has the same device number and `/proc/self/mountinfo` shows no mount at or below it (`mount`).

`paths.json` holds all fixed values: root, repository, origin, the keep list, the remote name, the **Drive id** of the folder `mlship/yaarian-offload/`, and the names of section 3. Its hash is part of the approval.
Not on the list, whatever it looks like: the main checkout, the ledger, other checkouts, Docker, shared caches, `~/projects/t007-parked-artifacts`, `paseo-ml-ship`. Their briefs and reports (about 100 MiB) stay.

## 3. When an item is refused
Classes: **never** (outside section 2, or `protected`), **hot** (any other reason below), **cold** (no reason at all). The reason codes are used in every file and test.

| Code | Rule |
|---|---|
| `keep`, `hold` | On the keep list: every `t-022*` (D-101) and the fixed review folders (D-312). Or in `hold.txt` (section 7) |
| `packages` | A folder named `node_modules`, `.venv`, `venv` or `site-packages` **at any depth**. Listed with its size; nothing in it is looked at |
| `protected` | An untracked or ignored file or folder with a name from the list below |
| `changed`, `hidden` | `git status` shows anything but ignored files; `git ls-files -v` shows a small letter or `S` |
| `unpublished` | HEAD, the branch tip, a commit in the worktree's own `logs/HEAD`, or a ref under `refs/worktree` or `refs/bisect` is not reachable from a branch that GitHub has now |
| `open_pr` | HEAD is a commit of an open pull request that is not on `main`; or its branch has an open one; or an open one has the task's number in its branch name |
| `task_unknown`, `task_mismatch` | The folder name has no `t-NNN`; or a branch is checked out whose name has another number or none |
| `not_finished` | No finished pull request **and** the task was not accepted 7 days ago (section 8) |
| `idle` | Newest entry in `logs/HEAD` younger than 48 hours. File dates are no proof: all git logs had today's date |
| `in_use`, `container` | A process has its folder, an open file or a mapped file in it; a container's mount or its `com.docker.compose.project.working_dir` label names it |
| `nested`, `link_out`, `special_file`, `xattr` | A `.git` below the top; a link that leads out of the item; a socket, pipe or device; extra attributes or access lists |
| `unknown_ignored` | An ignored name other than `dist`, `__pycache__`, `.pytest_cache`, `.hypothesis`, `.ruff_cache`, `.mypy_cache`, `.coverage`, `data` |
| `facts` | A fact is missing, partial or older than 30 minutes; also an open pull request whose head is not in the local copy. This refuses **every** item |

**Protected names**, compared without regard to capital letters, for every untracked or ignored entry, also in `data/`:
- **Keys:** `*.pem *.key *.p8 *.p12 *.pfx *.ppk *.jks *.keystore *.kdbx *.mobileprovision *.cer *.gpg *.asc id_rsa* id_dsa* id_ecdsa* id_ed25519* *authkey* *private*key* *keypair*`
- **Logins:** `.env* *.env *credential* *secret* *password* *passwd* *token* *service*account* *cookie* auth.json hosts.yml rclone.conf kubeconfig* .netrc _netrc .npmrc .pypirc .pgpass .my.cnf .git-credentials google-services.json GoogleService-Info.plist`
- **Transcripts and history:** `*_history *.jsonl *transcript* *.session`
- **Folders:** `.ssh .aws .azure .gcloud .gnupg .docker .kube .config .claude* .codex* .gemini .cursor .copilot .antigravity* .agy* .paseo* .continue .aider* sessions transcripts`

A tracked, unchanged file is on GitHub already and is not checked. Real false alarms today: 3 worktrees. **A secret under an ordinary name in `data/` cannot be recognised.** So the report names every top entry of `data/` with count and size (0.2 GiB in all).

**`.venv` is treated like `node_modules`:** it can be made again from `uv.lock`, it is as large as everything else together, and it is full of key-like names. `agent-scratch-clean` does not cover it, so such worktrees stay until the human removes it.

## 4. States, and the deletion step by step
| State | Moved on by | What exists | After a crash |
|---|---|---|---|
| listed | `classify` | An entry in `list.json` with a hash per top folder | List again |
| packed | `pack`: cold in two lists at least 48 hours apart with equal hashes | `<id>.tar.gz` on Drive, `packed.json` here | No `packed.json`: not packed. New id next time; the leftover file on Drive is reported |
| verified | `verify`: whole archive read back | `<id>.VERIFIED.json` on Drive and here | Verify again |
| held | 7 days after verification | nothing new | nothing |
| deleted | the delete command | Log entry; branch, git entry and archive stay | table below |
| refused | any step | Code and reason in the list | List again |

`<id>` is `<folder name>-<first 8 of HEAD>-<UTC time as 20261224t100000z>`. A restore changes no state.

**The delete command, for each item. Each log line is flushed to disk, with its folder, before the next step.** The last column is the required result if the program is killed right after the step.

| # | Step | Killed here |
|---|---|---|
| 1 | Stop file? All rules of sections 2 and 3 (facts are collected again when older than 30 minutes); process check as root; Drive copy is one file with the same id, size and MD5; 7 days over | Nothing happened |
| 2 | Log `aside_begin` | Folder in place: the next run logs `back_done` |
| 3 | Rename to `.offload-<id>` with `renameat2(RENAME_NOREPLACE)`, never `os.rename` | Next run: names equal the manifest and old path free: rename back. Otherwise leave and report |
| 4 | Process check again. Stream the archive from Drive; compare both ways: names, type, mode, size, time, SHA-256, link text. Then the git entry (below) | as 3 |
| 5 | Process check again (folders, open files, mapped files). Every entry still has the inode, size, mtime and ctime of the comparison | as 3 |
| 6 | Log `delete_begin` | as 3 |
| 7 | Remove **exactly the compared names**, each through its open folder and only if its four values are unchanged; folders with `rmdir`, deepest first. Never a whole tree | **Never touched again.** Reported with its path and the archive's name; the human decides |
| 8 | Log `delete_done`, or `left` with the names that stayed | Folder gone: log it. Folder there: as 7 |

- Any failure in 3 to 5 renames back at once. A name that changed or appeared in step 7 stays, so `rmdir` fails and the item is reported as `left`. That is the right result.
- **Only the delete command repairs, at its start, and it only renames back or reports.** The timer sees `.offload-*` folders, reports them, and touches nothing.
- **Git entry:** the archive also holds `HEAD` and `logs/HEAD` of `.git/worktrees/<entry>`. They are read as plain files and compared; they are the only things in the archive that are not in the folder. No git command runs in a set-aside folder.
- **Git is not called at the end**, because a new worktree at the old path takes over the entry, and `git worktree remove` would then delete the new work (tested; 24 of 24 cases survive this way). The entry stays as "prunable".
  **Never run `git worktree prune` while an `.offload-*` folder exists:** a folder renamed back would no longer be a worktree. If that happened, the command says so; no file is lost.

## 5. Dangers, guards and tests
| T | Danger | Guard (section) | Test on made-up folders with a stand-in for Drive |
|---|---|---|---|
| 1 | A file changes while it is packed | size, mtime, ctime, inode before and after reading; hashes after the pack | Write during the pack: no `packed.json` |
| 2 | A file changes after verification | step 4 | One byte changed, old date put back: folder is back, nothing deleted |
| 3 | A program writes during the comparison or the deletion | steps 5 and 7 | New file after step 4, and one during step 7: both survive |
| 4 | New worktree at the old path | steps 3 and 7, no git | At each of the 8 steps: its ignored file and its commit survive |
| 5 | Killed anywhere | table in 4 | Kill after each of the 8 steps: the result is the last column |
| 6 | Two runs, or a run beside the nightly backup | one `flock`; the timer run stops while `rclone` or `restic` runs | Second start does nothing |
| 7 | Wrong clock | 7 days by the `Date` of a Google answer, never by the local clock (10) | Local clock 8 days ahead: nothing eligible |
| 8 | Drive copy missing, trashed, shortened, swapped, or in another account | step 1; access only through the folder's id | Each one: refused, no marker |
| 9 | Drive, login or network gone, daily limit reached | an error or empty answer stops the run | Each command fails, returns nothing, or half: stop, no marker |
| 10 | The list of files is wrong although the MD5 matches | compare both ways, in `verify` and step 4 | A file left out of the pack: refused |
| 11 | Work that exists only here | `unpublished` (3) | Unpushed, amended, `refs/worktree` commit; branch deleted on GitHub |
| 12 | A login file is uploaded | `protected`, `packages` (3) | One file for each pattern, also in capitals, in `data/`; a key inside `node_modules` |
| 13 | Reused folder of another task | `task_mismatch`, `keep` (3) | Folder `t-019-x` on branch `agent/T-046-y` |
| 14 | Stale, reused or edited approval | section 6 | List of 8 days, second use, edited list, run of 25 hours |
| 15 | Link swapped in, hard links, strange names | open folders with `O_NOFOLLOW`; names are bytes | Swap during step 7; hard link outside unchanged; line break and invalid UTF-8 |
| 16 | **The only copy is trashed; Drive empties its trash after 30 days** | weekly check; older than 10 days: warning and no deletion | Copy trashed: reported while it can be restored |
| 17 | The tool or path list was changed; run from a checkout | hash check (7) | One byte changed; real remote from a checkout: refused |
| 18 | A guard such as dcg blocks a command | any unexpected exit code stops the run; no second way is tried | Stand-in answers "BLOCKED", exit 1: stop, nothing else is called |
| 19 | Deleting code exists too early | S1a to S4a contain none | `ast` search of all Python files: no call that removes, renames or truncates, no `ctypes`, no shell, no `rclone` word but `lsjson`, `rcat`, `cat` |
| 20 | Little free space | same run, same list (8) | Below the floor: list equal, warning visible |

**5.1 The user's Drive cleaner** trashes names like `.ds_store`, `*.tmp`, `*.part`, `*.swp`, `~$*`; ours never match. It only reports files over 1 GiB and older than 2 years, and equal files. D-310 protects `mlship/*`, but an old report does not know that:
**make a new scan before anyone uses or repairs the cleaner.** The delete command refuses to run without the `mlship/*` line.

## 6. The approval
The delete command writes the full list to `/var/lib/yaarian-offload/lists/<code>.txt` and shows a summary: space, number of worktrees, left out by reason, unusual names in `data/`, items whose task is not accepted or whose pull request was closed unmerged,
age of the last weekly check and restore test. Then: *type the code to delete exactly these, `without NAME` to take one off (new code), or Enter to stop.*
- **Approved is** the SHA-256 over the full list (folder, HEAD, manifest hash, MD5 and Drive id per item), `tool_sha256` and `paths_sha256`. The code is its first 8 characters.
- **Valid once.** The code can be typed at once, or within 7 days of the list with `delete <code>`; the run ends after 24 hours. Items not reached stay held. Nothing is ever added.
- D-303 excludes the standing "take the recommendations". A chat message or a log entry is not an input. The orchestrator logs the approval afterwards.

## 7. Keeping agents out
`/opt/yaarian-offload/<commit>/` (program and `paths.json`) and `/var/lib/yaarian-offload/` (`approved.json`, lists, log) belong to root; others only read. The human installs with `sudo` and starts deletions with `sudo -k`, then
`sudo /opt/yaarian-offload/current/delete`. Root does the process check, the hashes and the log; a child as uid 1000 does all work on files.
- **Before S5 is installed every run uses made-up folders and a stand-in for Drive.** The program refuses the real remote unless it runs from `/opt/yaarian-offload/<commit>/`, that folder is root's, and both hashes equal `approved.json`.
- **`hold.txt`** (`~/.local/state/yaarian-offload/`): one folder name per line; the orchestrator writes it from Paseo's list of agents that are not archived. It can only refuse more. Older than 24 hours or missing: no deletion.
- **What this cannot stop:** agents run as the same user. They can delete a worktree or the Drive copy without this tool, `docker` and `wsl.exe -u root` are as good as root (not tried), and dcg does not see what a Python program deletes. It prevents mistakes, not harm.

## 8. Triggers
- **Finished:** pull request merged or closed; or none, and the task's newest `accept` is 7 days old. Source: `ship/events.jsonl` in the main checkout, field `ts` of the newest line for that `task` among `accept`, `reject`, `block`, `task_start`; it must be `accept`. (`updated_at` in `status.json` moves
  with every edit.) The first tasks reach 7 days today at 16:57 EST.
- **Daily at 05:00:** weekly check if due, collect, classify, pack, verify. **Every hour:** if D: has under **200 GiB** free and the last run is over 6 hours old, the same run at once, and a warning. The rules do not change (G6).
- **Once a month:** a list for the human if anything is held for 7 days (or when they ask), and one restore test: the orchestrator runs `restore` for one archive into a new folder under its own `data/` and clears it with `agent-scratch-clean`.
- **Warnings** go two ways: the Windows message that the backup job already uses, and `WARNING.txt` in the state folder, which the orchestrator reads at each start and puts in the chat. The second still works if Windows programs are switched off for WSL.

## 9. How the space returns to D: (S6, the human's steps)
Deleting inside WSL does not shrink the disk file, and does not reliably stop its growth: it grew by 6.2 GiB in a test although about 47 GiB was free inside. Only compacting returns space (today at most about 53 GiB).
1. Stop agents and containers, push, publish the ledger, no upload or backup running. Note `df -B1 / /mnt/d`.
2. In `run_compact.ps1` and `diskpart_compact.txt` replace the old C: path with `D:\WSL\Ubuntu\ext4.vhdx`. **Remove the last line, `--set-sparse true`:** sparse disks may corrupt data (microsoft/WSL issue 13075), and from WSL 3.0.2 that line would work.
3. Run it from Windows as administrator, without interruption. Then `git fsck` in the main checkout, and compare `df`.

**The nightly restic job** gets its own note in S6, in this order: password stored outside this computer; `check --read-data` and a restore test on Drive; write straight to Drive; 7 good nights; second restore test; only then H5. Its dump must look for `yaarian-postgres-1`.

## 10. Files and formats
Folder `D` = `~/.local/state/yaarian-offload/`. Every JSON file has `format: 1`, `run` (UTC time as in the id), `tool_sha256`, `paths_sha256`. Names are `os.fsdecode` text with ASCII-only JSON, so every byte comes back.
**No file is ever replaced or renamed:** each has a new name, is created with `O_EXCL` and flushed. One that does not parse counts as missing. `log.jsonl` and `D/WARNING.txt` (date and text) only grow.

| File | Fields |
|---|---|
| `D/facts/<run>/` | `heads.txt` (raw `ls-remote`); `prs.json` (raw); `containers.json` `[{id, paths:[…]}]`; `in_use.json` `{unreadable, paths:[…]}`; `tasks.json` `{task: {event, ts}}`; `clock.json` `{google_date}`; `meta.json` `{complete, commands:[{name, exit, count}]}` |
| `D/list/<run>.json` | `items: [{name, class, reasons:[code], detail:[relative path], head, branch, task, prs:[n], last_use, bytes, packages_bytes, folders:[{name, entries, bytes, sha256}], data:[{name, files, bytes}]}]`, and the same as `<run>.txt` for people |
| Archive, tar.gz (PAX) | `tree/…`; `git-pointer.txt` (the item's `.git`); `git-entry/HEAD`, `git-entry/logs-HEAD`; last `manifest.jsonl`: `{path, type: f\|d\|l, mode, size, mtime_ns, sha256, link}`. Hard links are stored as full files |
| `D/packed/<id>.json` | `id, name, head, archive_md5, archive_bytes, manifest_sha256, entries, list_run` |
| `<id>.VERIFIED.json` (Drive and `D/verified/`) | the same, plus `drive_id, drive_btime, verified_google_date` |
| `D/copies/<run>.json`; `D/restore-tests/<run>.json` | `checked_google_date, missing:[id]`; `id, google_date, equal` |
| `approved.json` (root) | `commit, tool_sha256, paths_sha256, installed_at`. `tool_sha256` is the hash over the sorted lines `<sha256>  <relative path>` of all installed files except `paths.json` |
| `log.jsonl` (root) | `{ts, code, id, step: aside_begin\|back_done\|delete_begin\|delete_done\|left, detail}` |

**Outside commands, nothing else, never through a shell.** `G` = `git --no-optional-locks -c core.fsmonitor=false -c core.hooksPath=/dev/null -C <folder>`, with `GIT_CONFIG_GLOBAL=/dev/null` and `GIT_CONFIG_NOSYSTEM=1` where no network is needed.
`R` = `--drive-root-folder-id <id> GDrive_5TB_write:`.

| Program | Command |
|---|---|
| `collect` | `git -C <repo> ls-remote --heads origin`; `gh pr list --repo fraz7900/ML-in-Production --state all --limit 2000 --json number,state,headRefName,headRefOid` (2000 rows = partial); `docker ps -aq --no-trunc`; `docker inspect --format '{{.Id}} {{json .Mounts}} {{json (index .Config.Labels "com.docker.compose.project.working_dir")}}' <ids>` (never the full output: it shows passwords); `curl --silent --show-error --head --max-time 20 https://www.googleapis.com/` |
| `classify` | `G worktree list --porcelain -z`; `G config --get remote.origin.url`; `G status --porcelain=v1 -z --untracked-files=all --ignored=matching`; `G ls-files -v -z`; `G rev-parse --verify HEAD`; `G symbolic-ref -q HEAD`; `G for-each-ref --format=%(objectname) refs/worktree refs/bisect`; `G cat-file --batch-check`; `G rev-list --stdin` |
| `pack`, `verify`, `restore`, `check_copies`, `delete` | `rclone lsjson --files-only --hash --metadata R`; `rclone rcat --drive-stop-on-upload-limit R<id>…` (it overwrites, so the listing must first show that the name is free); `rclone cat R<id>…` |

## 11. Slices: the backbone of the briefs
Code in `tools/yaarian-offload/`, Python 3 standard library only, started with `python3 -I`. About 400 lines each with tests. **Every slice up to S4a has test 19.** Exit codes: 0 done, 2 facts incomplete, 3 stopped by a guard.

| Slice | Does | Input → output | Must refuse | Tests |
|---|---|---|---|---|
| **S1a** `collect`, `classify` | `collect` (about 50 lines) runs its commands and reads `/proc` and `events.jsonl`; writes facts. `classify` applies sections 2 and 3. It runs in `bwrap --ro-bind / / --tmpfs /run --unshare-net` with only its output folder writable, and starts only git | commands → `facts/<run>/`; facts + `paths.json` + `hold.txt` → `list.json` with class and reasons | Every code of section 3, one test each. Partial facts: every item gets `facts` | 9 (facts), 11, 12, 13, 18, 19; the same list without network; all made-up files unchanged afterwards |
| **S1b** report | Adds sizes, a hash per top folder (over path, type, size, mode, mtime, ctime, inode), `data/` names, `packages_bytes`; writes `<run>.txt`. **The first list is shown to the human** | `list.json` → complete `list.json`, `.txt` | An item whose folder cannot be read to the end | 15 (names), 19; 100,000 files give a list under 1 MB |
| **S2a** `pack` | For items cold in two lists 48 hours apart with equal hashes: streams the archive to `rclone rcat`, nothing on disk; counts MD5 | two lists → archive on Drive, `packed/<id>.json` | Real remote outside `/opt`; name exists on Drive; any change while reading; not cold now | 1, 6, 9, 12, 15, 17, 18, 19 |
| **S2b** `verify` | Lists the file (one, size, MD5), reads it back, checks manifest against `tree/` both ways and against the folder's present names; takes the Google date | `packed/<id>.json` → `VERIFIED.json` here and on Drive | Any difference; folder changed since the pack | 7, 8, 9, 10, 19; killed at each step |
| **S3** `restore`, `check_copies` | `restore <id> <new empty folder>`: unpacks `tree/`, checks against the manifest. The item's `.git` appears as `git-pointer.txt`, so git finds no repository; it prints how to make a worktree at that commit. `check_copies`: weekly listing of all ids in the root log: there, same id and MD5 | archive → folder, `restore-tests/<run>.json`; log → `copies/<run>.json` | A folder that exists or is not empty; paths with `..` or absolute; anything outside the new folder | 8, 15, 16, 19; restored equals original; `git` in the copy finds nothing |
| **S5** `install`, `run`, timers | `install` (human, root): copies one commit, shows both hashes, writes `approved.json`. `run`: hash check, lock, then collect to verify. Two user timers (section 8), warnings. The human first makes the Drive folder; its id goes into `paths.json` by pull request. **Then the first real pack, verify and restore rehearsal, by the installed copy** | commit → `/opt/…`; timer → facts, lists, archives | Wrong hash, not root's folder, stop file `D/STOP`, second run | 6, 7, 17, 18, 19, 20 |
| **S4a** `delete --check` | Steps 1 and 4 of section 4 without the rename; approval screen and code; prints "would delete" | list + `VERIFIED.json` + Drive → `lists/<code>.txt` | Every condition of G2 missing one at a time; `hold.txt` missing or over 24 hours old, last weekly check over 10 days, last restore test over 40 days, no `mlship/*` line | 2, 7, 8, 9, 10, 14, 17, 18, 19 |
| **S4b** `delete` | Steps 1 to 8 and the repair at the start. Installed only after the human has seen the first list | typed code → log, folders gone | Anything that differs from the comparison | 2, 3, 4, 5, 14, 15, 18; prune while set aside: plain message |
| **S6** | Section 9 as instructions and the restic note | text | | the human does them |

## 12. Open for the human
1. **Worktrees that never had a pull request** (the 91 of section 1): include them? (a) **Recommended: yes**, 7 days after the task is accepted, as written here. (b) No: they stay.
2. **The barrier** of section 7: (a) **Recommended: yes**, root owns the tool. (b) Without it S4a and S4b are not built.
3. **Is the restic password stored outside this computer?** If not: do it now, and never send it to an agent.

## 13. Not verified
- **Paseo's own command:** calling it was refused to me, even its help. So the design does not use it. A running agent is found by its process (seen for the one that was running), an idle one only through `hold.txt`.
- **The names of the fixed review folders** are written nowhere that I found. The orchestrator must put them into `paths.json` before S5.
- From the reviewer's tests, not mine: `RENAME_NOREPLACE`, `bwrap`, the 24 cases, Drive's 30 days. From documentation only: `--drive-root-folder-id`, `btime`, the 750 GiB a day.
- The rights of the `GDrive_5TB_write` login, free space on Drive, the speed of reading back, whether files carry extra attributes, and whether the Windows message works from a timer.

## 14. Findings of both reviews
| Findings | Now |
|---|---|
| F-1 new worktree at the old path; F-23 only compared names; F-25 prune; F-28 repair | Done: section 4, T3 to T5. A half-deleted item is never finished |
| F-2, F-21 (BLOCKER) names and keys inside packages; F-33 leave out | Done by D-319: `packages` refuses, T12; all five parts of F-33 are gone |
| F-3 older commit of an open pull request; F-31 reused folders | Done: `open_pr`, `task_mismatch`, `keep`, T13 |
| F-4 check inside Drive's 30 days; F-12 which Drive | Done: weekly, T16; the folder's id, T8 |
| F-5 amended commits and hidden files; F-10 `data/`; F-22 protected names | Done: refused, or named in the report; section 3, T11, T12 |
| F-6 dates; F-14 outside facts; F-15 too much; F-32 overtaken text | Done: sections 1 and 9, "Decided since"; the spec is changed by its owner |
| F-7 meaning of the approval; F-8 what the human sees | Done: D-316, section 6, T14 |
| F-9, F-26 S1 harmless by construction; F-24 real runs only by the installed copy | Done: two programs, T19 in every slice up to S4a, T17 |
| F-11 partial answers; F-29 floor and warnings; F-30 things to guess | Done: `facts`, sections 8, 10 and 11, T20. Part 4 of F-30 fell away with the package rule |
| F-13 flush, times, attributes; F-27 restored copy tied to git | Done: section 4, `xattr`; `git-pointer.txt` in S3 |
