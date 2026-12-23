# T-046 design note: moving finished work to Google Drive (S0, revision 4)

Basis: `tasks/T-046.md` (its guarantees are G1 to G8 here), D-303, D-316, D-319, and three reviews (section 14). Measured 2026-12-23, 02:03 to 04:40 EST, read only. 1 GiB = 1.074 GB.

**Decided since revision 1.** D-306: work starts early, claude3 writes the code; its "installed packages are archived too" is **replaced by D-319: they are never packed**. D-310: the cleaner's protection list has our folders.
D-312, D-321: ten fixed review folders. D-323: agents can now remove their own `node_modules` (Codex agents cannot). D-316: the whole tool is built; the list after S1 is only **shown**, and the yes that counts is typed at the deletion.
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
| Worktrees in the project's folder; all of them with the checkouts | 554, all registered with git; 168.8 GiB, of it `node_modules` 151.5 | `git worktree list --porcelain`; own `lstat` scan |

**The 554 by the rules of section 3** (first match wins): changed or untracked 21; unpublished 27; open pull request for the commit or branch 30; open for the task 175; used in the last 48 hours 46; `t-022*` 4;
`packages` 62; unpublished commits in the own git log 3; protected name 3; `task_unknown` or `task_mismatch` 10; `not_finished` 90 (0.4 GiB; 32 of them belong to an accepted task and become cold as its 7 days end).
**Cold today: 83 worktrees, 0.49 GiB.** Revision 3 said 84 and 2.3 GiB, but 1.8 GiB of that was one npm download cache. Of the 0.49 GiB, 0.28 are files that GitHub has; the 0.21 that exist only here are
`dist` and tool caches, and one small `data/`. **So the tool moves almost nothing today.** Its worth is that finished work leaves by itself from now on.
**Dates.** The first deletion comes at the earliest 9 days after the installed tool first runs (2 days quiet, 7 days held). **This tool does not rescue this round**; what helps now is fewer package copies and a compaction (section 9).

## 2. The path list
One root: `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/`. Every **direct child** is an item. Its name has only `[a-z0-9-]` (`name`; this also refuses `.offload-*` folders, which are listed as left over). All must hold, else it is refused:
1. `git worktree list` of `/home/fraz79/projects/paseo-trial-repo` names it (`not_registered`). Its `.git` is a plain file that points to that repository's `.git/worktrees/<entry>`, whose `gitdir` points back (`pointer`).
2. The main repository's `origin` is `https://github.com/fraz7900/ML-in-Production.git` (`origin`).
3. `realpath` equals the path, the owner is uid 1000 (`link_path`, `owner`). Every folder inside has the same device number and `/proc/self/mountinfo` shows no mount at or below it (`mount`).

`paths.json` has the fields `format, root, repo, origin, keep, keep_prefixes, remote, drive_folder_id, package_names, protected_names, ignored_names`. `keep` holds the ten names of D-321, `keep_prefixes` holds `t-022` (D-101).
`drive_folder_id` is the Drive id of `mlship/yaarian-offload/` and may be null until S5. The hash of the file is part of the approval.
Not on the list, whatever it looks like: the main checkout, the ledger, other checkouts, Docker, shared caches, `~/projects/t007-parked-artifacts`, `paseo-ml-ship`. Their briefs and reports (about 100 MiB) stay.

## 3. When an item is refused
Classes: **never** if `protected` or a code of section 2 is among the reasons, **hot** for any other reason, **cold** for none. `classify` collects **all** reasons, not only the first. It walks the folder itself: every entry on disk that
`git ls-files` does not name is untracked or ignored.

| Code | Rule |
|---|---|
| `keep`, `hold` | The name is in `keep` or begins with one of `keep_prefixes`; or it is in `hold.txt` (section 7). A missing or old `hold.txt` gives a warning in the list and changes no class |
| `packages` | A folder named `node_modules`, `.venv`, `venv`, `site-packages` or `_cacache` (npm's download cache) **at any depth**. It is only measured with `lstat`; no name from inside appears anywhere |
| `protected` | An untracked or ignored file or folder with a name from the list below |
| `changed`, `hidden` | `git status` shows anything but ignored files; `git ls-files -v` shows a small letter or `S` |
| `unpublished` | HEAD, the branch tip, a commit in the worktree's own `logs/HEAD`, or a ref under `refs/worktree` or `refs/bisect` is not reachable from a branch that GitHub has now |
| `open_pr` | HEAD is a commit of an open pull request that is not on `main`; or its branch has an open one; or an open one has the task's number in its branch name |
| `task_unknown`, `task_mismatch` | The folder name has no `t-NNN`; or a branch is checked out whose name has another number or none |
| `not_finished` | No finished (merged or closed) pull request **of its own**, and the task was not accepted 7 days ago (section 8). A pull request is the worktree's own if its branch is the one checked out, or its `headRefOid` equals HEAD. The task number counts only for `open_pr` |
| `idle` | Newest entry in the worktree's `logs/HEAD` younger than 48 hours, or no such file. File dates are no proof: all git logs had today's date |
| `in_use`, `container` | A process has its working folder, an open file or a mapped file at the item or below it. A container's mount is the item, below it **or above it**, or its `com.docker.compose.project.working_dir` label is the item or below it |
| `nested`, `link_out`, `special_file`, `xattr`, `hard_link` | A `.git` below the top; a link that leads out of the item; a socket, pipe or device; extra attributes or access lists; a file with more than one name (none of the cold ones today) |
| `read_error` | The program cannot read the folder or its git entry to the end. It refuses this item only. (An outside command that fails stops the run instead, section 10) |
| `unknown_ignored` | An ignored path of which **no part** is `dist`, `__pycache__`, `.pytest_cache`, `.hypothesis`, `.ruff_cache`, `.mypy_cache`, `.coverage` or `data`. (The caches hold their own `.gitignore`, so git prints `.ruff_cache/0.17.7/`) |
| `facts` | A fact is missing, partial or too old (section 10). This refuses **every** item |

**Protected names**, compared without regard to capital letters, for every untracked or ignored entry, also in `data/`:
- **Keys:** `*.pem *.key *.p8 *.p12 *.pfx *.ppk *.jks *.keystore *.kdbx *.mobileprovision *.cer *.gpg *.asc id_rsa* id_dsa* id_ecdsa* id_ed25519* *authkey* *private*key* *keypair* *api*key* *_key.* *-key.* *keys.*`
- **Logins:** `.env* *.env *credential* *secret* *password* *passwd* *token* *service*account* *cookie* auth.json hosts.yml rclone.conf kubeconfig* .netrc _netrc .npmrc .pypirc .pgpass .my.cnf .git-credentials google-services.json GoogleService-Info.plist session.json login.json *.jwt`
- **Transcripts and history:** `*_history *.jsonl *transcript* *.session`
- **Folders:** `.ssh .aws .azure .gcloud .gnupg .docker .kube .config .claude* .codex* .gemini .cursor .copilot .antigravity* .agy* .paseo* .continue .aider* sessions transcripts`

A tracked, unchanged file is on GitHub already and is not checked. Real false alarms today: 3 worktrees. **A secret under an ordinary name in `data/`, or inside an archive, cannot be recognised.** So the report names the top entries of every untracked or ignored folder called `data`, at any depth, with count and size, and marks archives.

**`.venv` is treated like `node_modules`:** it can be made again from `uv.lock`, it is large, and it is full of key-like names. `agent-scratch-clean` removes `node_modules` only, so worktrees with a `.venv` or `_cacache` stay until the human removes those.

## 4. States, and the deletion step by step
| State | Moved on by | What exists | After a crash |
|---|---|---|---|
| listed | `classify`, `report` | An entry in `D/list/<run>.json`, for a cold item with a hash per top folder | List again |
| packed | `pack`: cold in two lists at least 48 hours apart with equal hashes | `<id>.tar.gz` on Drive, `packed.json` here | No `packed.json`: not packed. New id next time; the leftover file on Drive is reported |
| verified | `verify`: whole archive read back | `<id>.VERIFIED.json` on Drive and here | Verify again |
| held | 7 days after verification | nothing new | nothing |
| deleted | the delete command | Log entry; branch, git entry and archive stay | table below |
| refused | any step | Code and reason in the list | List again |

`<id>` is `<folder name>-<first 8 of HEAD>-<UTC time as 20261224t100000z>`. A restore changes no state.

**The delete command, for each item. Each log line is flushed to disk, with its folder, before the next step.** The last column is the required result if the program is killed right after the step.

| # | Step | Killed here |
|---|---|---|
| 1 | Stop file? All rules of sections 2 and 3 (facts are collected again when too old); process check as root; Drive copy is one file with the same id, size and MD5; 7 days over | Nothing happened |
| 2 | Log `aside_begin` with a hash over all names in the folder | Folder in place: the next run logs `back_done` |
| 3 | Rename to `.offload-<id>` with `renameat2(RENAME_NOREPLACE)`, never `os.rename` | Next run: the names give the same hash and the old path is free: rename back. Otherwise leave and report. **In neither place:** log `missing` and report it with the archive's name |
| 4 | Process check again. Read the four values (inode, size, mtime, ctime) of every entry **first, its content after that**. Stream the archive from Drive; compare both ways: names, type, mode, size, time, SHA-256, link text. Then `.git` and the git entry (below) | as 3 |
| 5 | Process check again (folders, open files, mapped files). Every entry still has the four values read in step 4 | as 3 |
| 6 | Log `delete_begin` | as 3 |
| 7 | Remove **exactly the compared names**, each through its open folder: files and links only if their four values are unchanged; folders with `rmdir`, deepest first, only if inode and device are the same (their times change when files go). The item's own `.git` is the last file. Never a whole tree | **Never touched again.** Reported with its path and the archive's name; the human decides |
| 8 | Log `delete_done`, or `left` with the names that stayed | Folder gone: log it. Folder there: as 7 |

- Any failure in 3 to 5 renames back at once. A name that changed or appeared in step 7 stays, so `rmdir` fails and the item is reported as `left`. That is the right result.
- **Only the delete command repairs, at its start, and it only renames back or reports.** The timer sees `.offload-*` folders, reports them, and touches nothing.
- **Git entry:** the archive also holds `HEAD` and `logs/HEAD` of `.git/worktrees/<entry>`. They are read as plain files and compared; they are the only things in the archive that are not in the folder. The item's own `.git` **is** one of the compared names: it is compared with `git-pointer.txt`. No git command runs in a set-aside folder.
- **Git is not called at the end**, because a new worktree at the old path takes over the entry, and `git worktree remove` would then delete the new work (tested; 24 of 24 cases survive this way). The entry stays as "prunable".
  **Never run `git worktree prune` while an `.offload-*` folder exists:** a folder renamed back would no longer be a worktree. `git gc` itself does it for entries older than 3 months. If it happened, the command says so; no file is lost.

## 5. Dangers, guards and tests
| T | Danger | Guard (section) | Test on made-up folders with a stand-in for Drive |
|---|---|---|---|
| 1 | A file changes while it is packed | the four values before and after reading; hashes after the pack | Write during the pack: no `packed.json`, and nothing stays in the stand-in |
| 2 | A file changes after verification | step 4 | One byte changed, old date put back: folder is back, nothing deleted |
| 3 | A program writes during the comparison or the deletion | steps 5 and 7 | New file after step 4, and one during step 7: both survive. An ordinary item with subfolders ends as `delete_done` |
| 4 | New worktree at the old path | steps 3 and 7, no git | At each of the 8 steps: its ignored file and its commit survive |
| 5 | Killed anywhere | table in 4 | Kill after each of the 8 steps: the result is the last column |
| 6 | Two runs, or a run beside the nightly backup | one `flock`; the timer run stops while `rclone` or `restic` runs | Second start does nothing |
| 7 | Wrong clock | 7 days by the `Date` of a Google answer, never by the local clock (10) | Local clock 8 days ahead: nothing eligible |
| 8 | Drive copy missing, trashed, shortened, swapped, or in another account | step 1; access only through the folder's id | Each one: refused, no marker |
| 9 | Drive, login or network gone, daily limit reached | an error or empty answer stops the run | Each command fails, returns nothing, or half: stop, no marker |
| 10 | The list of files is wrong although the MD5 matches | compare both ways, in `verify` and step 4 | A file left out of the pack: refused |
| 11 | Work that exists only here | `unpublished` (3) | Unpushed, amended, `refs/worktree` commit; branch deleted on GitHub |
| 12 | A login file is uploaded | `protected`, `packages` (3); `pack` opens only names checked before the first byte (11) | One file for each pattern, also in capitals, in `data/`; a key inside `node_modules`; **a protected file that appears after the listing is not in what the stand-in received** |
| 13 | Reused folder of another task | `task_mismatch`, `keep` (3) | Folder `t-019-x` on branch `agent/T-046-y` |
| 14 | Stale, reused or edited approval | section 6 | List of 8 days, second use, edited list, run of 25 hours |
| 15 | Link swapped in, strange names | open folders with `O_NOFOLLOW`; names are bytes | Swap during step 7: outside file unchanged; line break and invalid UTF-8 |
| 16 | **The only copy is trashed; Drive empties its trash after 30 days** | weekly check; older than 10 days: warning and no deletion | Copy trashed: reported while it can be restored |
| 17 | The tool or path list was changed; run from a checkout | hash check (7) | One byte changed; real remote from a checkout: refused |
| 18 | A guard such as dcg blocks a command | any unexpected exit code stops the run; no second way is tried | Stand-in answers "BLOCKED", exit 1: stop, nothing else is called |
| 19 | Deleting code exists too early | S1a to S4a contain none | `ast` search of all Python files of the program, not those under `tests/`: no call that removes, renames or truncates, no `ctypes`, no shell, no `rclone` word but `lsjson`, `rcat`, `cat` |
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
`/opt/yaarian-offload/<commit>/` (program and `paths.json`) and `/var/lib/yaarian-offload/` (`approved/<commit>.json`, lists, log) belong to root; others only read. The human installs with `sudo` and starts deletions with `sudo -k`, then
`sudo /opt/yaarian-offload/current/delete`. Root does the process check, the hashes and the log; a child as uid 1000 does all work on files.
- **Before S5 is installed no program that calls `rclone` may touch real folders or the real Drive:** it uses made-up folders and a stand-in. `collect`, `classify` and `report` may read the real folders from a checkout, because they only read.
  The real remote is refused unless the program runs from `/opt/yaarian-offload/<commit>/`, that folder is root's, `current` points to it, and both hashes equal `approved/<commit>.json`.
- **`hold.txt`** (`~/.local/state/yaarian-offload/`): one folder name per line; the orchestrator writes it from Paseo's list of agents that are not archived. It can only refuse more. Older than 24 hours or missing: no deletion.
- **What this cannot stop:** agents run as the same user. They can delete a worktree or the Drive copy without this tool, `docker` and `wsl.exe -u root` are as good as root (not tried), and dcg does not see what a Python program deletes. It prevents mistakes, not harm.

## 8. Triggers
- **Finished:** its own pull request is merged or closed; or it has none, and the task's newest `accept` is 7 days old. Source: `ship/events.jsonl` in the main checkout, field `ts` of the newest line for that `task` among `accept`, `reject`, `block`, `task_start`; it must be `accept`. (`updated_at` in `status.json` moves
  with every edit.) The first tasks reach 7 days today at 16:57 EST.
- **Daily at 05:00:** weekly check if due, collect, classify, report, pack, verify. **Every hour:** if D: has under **200 GiB** free and the last run is over 6 hours old, the same run at once, and a warning. The rules do not change (G6).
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
| `D/facts/<run>/` | `heads.txt` (raw `ls-remote`); `prs.json` (raw); `containers.json` `[{id, paths:[…]}]`; `in_use.json` `{unreadable, own_unreadable:[pid], paths:[…]}`; `tasks.json` `{"T-019": {event, ts}}`; `clock.json` `{google_date, local_date}`; `meta.json` `{complete, why_partial, ended, commands:[{name, exit, count}]}`. Written are only paths at or below the root, and container mounts above it |
| `D/class/<run>.json` (S1a) | `warnings:[text]`, `unreadable`, `items:[{name, class, reasons:[code], detail:[path], detail_left_out, head, branch, task, prs:[own numbers], last_use}]` |
| `D/list/<run>.json` (S1b) | the same, and for each item `bytes, packages_bytes, folders:[{name, entries, bytes, sha256}], data:[{name, files, bytes, archive}], data_left_out`; and `<run>.txt` for people |
| Archive, tar.gz (PAX) | `tree/…`; `git-pointer.txt` (the item's `.git`); `git-entry/HEAD`, `git-entry/logs-HEAD`; last `manifest.jsonl`: `{path, type: f\|d\|l, mode, size, mtime_ns, sha256, link}`. |
| `D/packed/<id>.json` | `id, name, head, archive_md5, archive_bytes, manifest_sha256, entries, list_run` (the newer of the two lists) |
| `<id>.VERIFIED.json` (Drive and `D/verified/`) | the same, plus `drive_id, drive_btime, verified_google_date` |
| `D/copies/<run>.json`; `D/restore-tests/<run>.json` | `checked_google_date, missing:[id]`; `id, google_date, equal` |
| `approved/<commit>.json` (root) | `commit, tool_sha256, paths_sha256, installed_at`. `tool_sha256` is the hash over the sorted lines `<sha256>  <relative path>` of all installed files except `paths.json` |
| `log.jsonl` (root) | `{ts, code, id, step: aside_begin\|back_done\|missing\|delete_begin\|delete_done\|left, names_sha256, detail}` |

**When facts are partial, and which clock counts.** All dates in our files are UTC as `2026-12-24T10:00:00Z`.
- 48 hours and 7 days count from `google_date`. Facts are too old when more than 30 minutes lie between the end of `collect` and the start of the program that uses them.
- Partial: a local clock more than 5 minutes away from `google_date`; 2000 pull requests in the answer; no `main` among GitHub's heads, or `main` or the head of an open pull request not in the local copy. Other heads that are not in the local copy are left out of `rev-list`.
- No containers is a complete answer, and `inspect` is not called. If a container vanishes between the two calls, both are repeated once; then the facts are partial. `unreadable` counts processes of other users; it is shown and does not make the facts partial. An unreadable process of uid 1000 is listed by number.
- Expected exit codes: `symbolic-ref -q` 0 or 1, everything else 0. Any other stops the run (T18).

**Outside commands, nothing else, never through a shell.** They are found through `PATH`, which the tests point to their stand-ins and the timers set to `/usr/local/bin:/usr/bin:/bin`. `G` = `git --no-optional-locks -c core.fsmonitor=false -c core.hooksPath=/dev/null -C <folder>`, with `GIT_CONFIG_GLOBAL=/dev/null` and `GIT_CONFIG_NOSYSTEM=1` where no network is needed.
`R` = `--drive-root-folder-id <id> GDrive_5TB_write:`.

| Program | Command |
|---|---|
| `collect` | `git -C <repo> ls-remote --heads origin`; `gh pr list --repo fraz7900/ML-in-Production --state all --limit 2000 --json number,state,headRefName,headRefOid`; `docker ps -aq --no-trunc`; `docker inspect --format '{{.Id}} {{json .Mounts}} {{json (index .Config.Labels "com.docker.compose.project.working_dir")}}' <ids>` (never the full output: it shows passwords); `curl --silent --show-error --head --max-time 20 https://www.googleapis.com/` |
| `classify` | `G worktree list --porcelain -z`; `G config --get remote.origin.url`; `G status --porcelain=v1 -z --untracked-files=all --ignored=matching`; `G ls-files -v -z`; `G rev-parse --verify HEAD`; `G symbolic-ref -q HEAD`; `G for-each-ref --format=%(objectname) refs/worktree refs/bisect`; `G cat-file --batch-check`; `G rev-list --stdin` |
| `pack`, `verify`, `restore`, `check_copies`, `delete` | `rclone lsjson --files-only --hash --metadata R`; `rclone rcat --drive-stop-on-upload-limit R<id>…` (it overwrites, so the listing must first show that the name is free); `rclone cat R<id>…` |

## 11. Slices: the backbone of the briefs
Code in `tools/yaarian-offload/`, Python 3 standard library only, started with `python3 -I`. About 400 lines each with tests. **Every slice up to S4a has test 19.** Each program takes `--paths FILE` and `--state D`. Exit codes: 0 done, 2 facts partial, 3 stopped by a guard, 64 wrong arguments.

| Slice | Does | Input → output | Must refuse | Tests |
|---|---|---|---|---|
| **S1a** `collect`, `classify` | `collect` runs its commands, reads `/proc` and `events.jsonl`, writes the facts and prints the run. `classify --run RUN` starts `rules.py` in `bwrap --ro-bind / / --tmpfs /run --unshare-net` with only `D/class` writable; that applies sections 2 and 3 and starts only git | commands → `D/facts/<run>/`; facts, `paths.json`, `hold.txt` → `D/class/<run>.json` | Every code of sections 2 and 3, one test each; an item with two reasons shows both. Partial facts: every item gets `facts` | 9 (facts), 11, 12, 13, 18, 19; each line on partial facts in section 10; a worktree without its own pull request, of a task with another merged one, is `not_finished`; `.ruff_cache` with its own `.gitignore` passes, an ignored `x.log` beside it does not; a process in `/` changes nothing; a second write to the same name fails; all made-up files unchanged |
| **S1b** `report` | Adds sizes for every item. For cold items `folders`: one entry for each direct subfolder and one named `.` for the files directly in the item; the hash is SHA-256 over one JSON line per entry (path, type, size, mode, mtime, ctime, inode), sorted by the bytes of the path. `data` as in section 3: `name` is the path from the item, `archive` marks `*.zip *.tar* *.tgz *.bundle *.sqlite`. `detail` and `data` hold at most 50 names, plus the number left out; the `.txt` says so. **The first list is shown to the human** | `D/class/<run>.json` → `D/list/<run>.json`, `.txt`. It changes no file | An item whose folder cannot be read to the end gets `read_error` | 15 (names), 19; `data/` three levels down appears with its path; 100,000 files give a list under 1 MB |
| **S2a** `pack` | For items cold in two lists 48 hours apart with equal hashes. **For each item it first lists all names, applies the rules of section 3 to that list and compares the folder hashes with `list_run`. It then opens only names from that list, never one found later.** Streams to `rclone rcat`, nothing on disk; counts MD5. **At any refusal it kills rclone before closing its input,** because a closed input counts as a finished upload | two lists → archive on Drive, `packed/<id>.json` | Real remote outside `/opt`; name exists on Drive; any change while reading; not cold now | 1, 6, 9, 12, 15, 17, 18, 19 |
| **S2b** `verify` | Lists the file (one, size, MD5), reads it back, checks manifest against `tree/` both ways and against the folder's present names; takes the Google date | `packed/<id>.json` → `VERIFIED.json` here and on Drive | Any difference; folder changed since the pack | 7, 8, 9, 10, 19; killed at each step |
| **S3** `restore`, `check_copies` | `restore <id> <new empty folder>`: unpacks `tree/`, checks against the manifest. The item's `.git` appears as `git-pointer.txt`, so git finds no repository; it prints how to make a worktree at that commit. `check_copies`: weekly listing of all ids in the root log: there, same id and MD5 | archive → folder, `restore-tests/<run>.json`; log → `copies/<run>.json` | A folder that exists or is not empty; paths with `..` or absolute; anything outside the new folder | 8, 15, 16, 19; restored equals original; `git` in the copy finds nothing |
| **S5** `install`, `run`, timers | `install` (shell, human, root): copies one commit, shows both hashes, writes `approved/<commit>.json`, and points the link `current` to it with `ln -sfn`. **That call is the only one that replaces anything, and the one exception to section 10.** `run`: hash check, lock, then collect to verify. Two user timers (section 8), warnings. The human first makes the Drive folder; its id goes into `paths.json` by pull request. **Then the first real pack, verify and restore rehearsal, by the installed copy** | commit → `/opt/…`; timer → facts, lists, archives | Wrong hash, not root's folder, not `current`, stop file `D/STOP`, second run | 6, 7, 17, 18, 19, 20; two commits installed one after the other: the older no longer runs |
| **S4a** `delete --check` | Steps 1 and 4 of section 4 without the rename; approval screen and code; prints "would delete" | list + `VERIFIED.json` + Drive → `lists/<code>.txt` | Every condition of G2 missing one at a time; `hold.txt` missing or over 24 hours old, last weekly check over 10 days, last restore test over 40 days, no `mlship/*` line | 2, 7, 8, 9, 10, 14, 17, 18, 19 |
| **S4b** `delete` | Steps 1 to 8 and the repair at the start. Installed only after the human has seen the first list | typed code → log, folders gone | Anything that differs from the comparison | 2, 3, 4, 5, 14, 15, 18; prune while set aside: plain message |
| **S6** | Section 9 as instructions and the restic note | text | | the human does them |

## 12. Open for the human
1. **Worktrees that never had a pull request** (the 90 of section 1): include them? (a) **Recommended: yes**, 7 days after the task is accepted, as written here. (b) No: they stay.
2. **The barrier** of section 7: (a) **Recommended: yes**, root owns the tool. (b) Without it S4a and S4b are not built.
3. **Is the restic password stored outside this computer?** If not: do it now, and never send it to an agent.

## 13. Not verified
- **Paseo's own command:** calling it was refused to me, even its help. So the design does not use it. A running agent is found by its process (seen for the one that was running), an idle one only through `hold.txt`.
- From the reviewers' tests, not mine: `RENAME_NOREPLACE`, `bwrap`, the 24 cases, Drive's 30 days. From documentation only: `--drive-root-folder-id`, `btime`, the 750 GiB a day.
- The rights of the `GDrive_5TB_write` login, free space on Drive, whether files carry extra attributes, and whether the Windows message works from a timer.

## 14. Findings of the three reviews
| Findings | Now |
|---|---|
| F-1 new worktree at the old path; F-23 only compared names; F-25 prune; F-28 repair | Done: section 4, T3 to T5. A half-deleted item is never finished |
| F-2, F-21 (BLOCKER) names and keys inside packages; F-33 leave out | Done by D-319: `packages` refuses, T12; all five parts of F-33 are gone |
| F-3 older commit of an open pull request; F-31 reused folders | Done: `open_pr`, `task_mismatch`, `keep`, T13 |
| F-4 check inside Drive's 30 days; F-12 which Drive; F-5 amended commits, hidden files; F-10 `data/`; F-22 protected names | Done: weekly, T16; the folder's id, T8; refused or named in the report, section 3, T11, T12 |
| F-6 dates; F-14 outside facts; F-15 too much; F-32 overtaken text; F-7, F-8 the approval | Done: sections 1, 6 and 9, "Decided since", T14; the spec is changed by its owner |
| F-9, F-26 S1 harmless by construction; F-24 real runs only by the installed copy | Done: two programs, T19 in every slice up to S4a, T17 |
| F-11 partial answers; F-29 floor and warnings; F-30 things to guess; F-13 flush, times, attributes; F-27 restored copy tied to git | Done: `facts`, sections 4, 8, 10 and 11, T20; `git-pointer.txt` in S3 |
| F-51 (MAJOR) a protected file that appears before the packing | Done: S2a, T12, T1 |
| F-52, F-53, F-55 to F-57 for S1a; F-54 for S1b | Done in sections 2, 3, 10 and 11, **except one half of sentence 8:** a process *above* an item does not count. 71 of 214 readable processes run in `/`, the home folder or the like, so every item would always be refused. For container mounts "above" stays, because such a container can write into the item. Added: `folders` only for cold items |
| F-58 step 7 | Done: section 4. For two names of one inode the simpler way: `hard_link` refuses. For the rename back, a hash of the names in the log instead of the manifest, so it needs no Drive |
| F-59 second installation; F-60 overtaken text | Done: S5, section 7; "Decided since", section 4 |
