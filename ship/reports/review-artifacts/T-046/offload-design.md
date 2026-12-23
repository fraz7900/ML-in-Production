# T-046 design note: moving finished work to Google Drive (S0, revision 2)

Basis: `tasks/T-046.md` (its eight guarantees, G1 to G8 here), D-303, D-306, section 6 of the plan, and the review `t046-s0-opus-r1` (F-1 to F-15, answered in section 14).
Measured 2026-12-23, 02:03 to 02:50 EST, read only. 1 GiB = 1.074 GB.

## 0. The design in short
1. **One kind of item: a whole finished worktree.** Not single files, not the main checkout, not shared caches.
2. **Listing, packing and checking run by themselves. Deleting never does.** The human starts it in their own terminal, for one exact list.
3. **The delete command trusts no marker.** For each item it reads the Drive copy again and compares it with the disk just before deleting. It never calls git to finish.
4. **Everything in an item is archived**, installed packages too (D-306).
5. **This tool does not rescue this round.** D: is full around Dec 31; the first deletion cannot come before Jan 2 (section 1).

## 1. Facts
| What | Value | Command |
|---|---|---|
| Free on D: | 329.4 GiB (353.6 GB) | `df -B1 /mnt/d` |
| WSL disk file | 606.9 GiB (651.7 GB) | `stat -c %s /mnt/d/WSL/Ubuntu/ext4.vhdx` |
| Used in WSL | 560.1 GiB, so compacting returns at most 46.8 GiB today | `df -B1 /` |
| Worktrees registered | 561: 554 in the worktree folder, 6 in `~/projects`, 1 nested | `git worktree list --porcelain` |
| All of these together | **168.8 GiB, 14.2 million files**; hard-linked files add at most 2.6 | own `lstat` scan, every one read to the end |
| of it `node_modules` | **151.5 GiB**, so only 17.3 GiB is anything else | same |
| Main checkout; ledger; four other checkouts (in the total) | 994 MiB (`.git` 576); 45 MiB; 297 to 313 MiB each | `du -sh` |
| Docker, all projects; restic copy on D: | images 0.65 GB, volumes 2.25 GB; 627 MiB | `docker system df`; `du -sh` |

**The 554 worktrees by the rules of section 3** (first match wins; last use is the newest entry in the worktree's own git log):

| Group | Worktrees |
|---|---|
| Changed or untracked files 21; HEAD on no GitHub branch 26 | 47 |
| HEAD is any commit of an open pull request, or its branch has one | 32 |
| The task has an open pull request (#74, #115, #167, #169 and the current ones) | 174 |
| Used in the last 48 hours | 46 |
| `t-022*` 4; nested repository 4; own git log with unpublished commits 4; protected name outside packages 2; protected name in `.venv` 7 | 21 |
| **Left, pull request merged or closed: 20.3 GiB** | **115** |
| **Left, never had a pull request (reviews, designs): 21.3 GiB** | **119** |

**The first list is at most 234 worktrees and 41.7 GiB, of which 38.4 GiB is `node_modules`.** If the user first removes only those (`quick-relief`, a separate list), about 3 GiB is left.

**Growth.** About 38 GiB a day over Dec 19 to 22; by day 18 to 69 (reviewer). The last 45 minutes, at night, added almost nothing.
- **D: is full around Dec 31** at 38 GiB a day; between Dec 27 and Jan 10 at the extremes.
- **Earliest first deletion: Jan 2**, and only if listing, packing and verifying ran from tomorrow: 48 hours of quiet, then 7 days of holding, so **9 days**. None of it is built yet, and each
  slice needs two reviews and a merge by the human. So it will be later. What helps first: fewer copies of `node_modules` (question 4), the quick relief, and a compaction.
- The disk file may grow to 1 TiB, 417 GiB more, but D: has 329. **D: fills up while Linux still shows free space.**

## 2. The exact path list
One root, written into the tool and covered by its hash: `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/`. An item is a **direct child** of it. All must hold:
1. `git worktree list` of `/home/fraz79/projects/paseo-trial-repo` names it. All 554 folders were registered; none was extra.
2. Its `.git` is a plain file that points into that repository's `.git/worktrees/<id>`, and that entry's `gitdir` points back.
3. The main repository's `origin` is exactly `https://github.com/fraz7900/ML-in-Production.git`.
4. `realpath` of the item equals its path, so neither it nor a parent is a link. Owner is uid 1000.
5. Every folder inside has the item's device number, and `/proc/self/mountinfo` shows no mount at or below it. Today there is none.

**Links inside** are never followed: files are opened with `O_NOFOLLOW` relative to an open folder, and a link is stored as text. A link that leads out refuses the item, except
`.venv/bin/python*`. **Also in the path list:** the Drive id of the folder `mlship/yaarian-offload/`. Every step compares it, so a login to another account is noticed.
**Not on the list:** the main checkout, the ledger, the four other checkouts, the rest of `~/.paseo-trial`, Docker, `~/Android`, `~/.npm`, `~/.gradle`, `~/.cache`.
`~/projects/t007-parked-artifacts` (853 MiB) and `paseo-ml-ship` (268 MiB) have no git remote, so nothing proves whose they are.

## 3. Classes
Checked in this order; the first match wins. **No match means refused. An unknown, partial or failed answer means refused.**

| Class | Rule a program can check | Real example |
|---|---|---|
| **Never** | Outside section 2, or a protected name (below) | n8n volumes; main checkout |
| **Hot** | On the keep list; changed, untracked or hidden file; unpublished commit; open pull request; process, container or agent in it; nested repository; idle under 48 hours | `t-046-offload` |
| **Cold** | Passes section 2, all ignored names are known, and a trigger in section 8 covers it | 234 worktrees, 41.7 GiB |
| **Regenerable** | A **label** in the report, not a way to skip the archive: `node_modules`, `.venv`, `dist`, `__pycache__`, tool caches, `.coverage`, Android `build`, `.cxx`, `.gradle` | 38.4 of the 41.7 GiB |

- **Open pull request:** any of these refuses. HEAD is a commit of an open pull request that is not on `main` (`git rev-list <open heads> --not main`); the branch has an open one; or the
  task number in the folder name has an open or parked one. All pages of `gh pr list` are read; a full last page or an open head that is unknown here refuses everything.
- **Unpublished:** HEAD, **every commit in the worktree's own git log** and every `refs/worktree/*` must be reachable from a GitHub branch now (`git ls-remote`, live). Amended or reset work
  that exists only here therefore keeps its worktree (4 today). That is simpler and safer than packing git bundles.
- **Hidden file:** `git ls-files -v` shows `skip-worktree` or `assume-unchanged`. None today.
- **Keep list**, in the hashed path list: every `t-022*` worktree. The human ordered that evidence kept (D-101).
- **Nested repository** (a `.git` below the top): it may hold commits that exist nowhere else, like the whole worktree inside `t-029-s5b/data/s5b/main`.
- **Known ignored names:** the regenerable ones plus `data/`. Any other refuses. **`data/` is allowed on purpose** although it can hold anything: 234 of the first 341 worktrees have one, and all
  of it is archived. The danger left is a secret under an ordinary name. So the report shows, per item, the top names, count and size in `data/`, with everything that is not a known cache marked.
- **Agents:** Paseo's list is read by status and page; `hasMore` or a count below the total refuses. An idle agent of finished work keeps its folder until someone archives the agent.

**Protected names, decided without opening a file:** `.env*`, `*.env`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.jks`, `*.keystore`, `*.kdbx`, `id_rsa*`, `id_ed25519*`, `id_ecdsa*`,
`*credentials*`, `auth.json`, `hosts.yml`, `rclone.conf`, `.netrc`, `.pypirc`, `.npmrc`, `*token*.json`, `*secret*`, `*password*`, `*keypair*`, `*_history`, `*.jsonl`, and any folder
`.ssh`, `.aws`, `.gnupg`, `.claude*`, `.codex*`. They apply to every untracked or ignored file. A tracked, unchanged file is on GitHub already.

**Inside `node_modules`** ordinary packages match too: 12 names in every full install, such as `jose/.../generate_secret.js` and a `.claude` folder in `thread-stream`. Rule:
1. The install record `node_modules/.package-lock.json` agrees with the **committed** `package-lock.json`: every package has the same path, version and integrity.
2. **No file is newer than that record by more than 5 seconds**, by modification time or by `ctime`, which ordinary tools cannot set back. Only `.vite` and `.vitest-cache` may be newer.
3. If both hold, a protected name there belongs to a package and is accepted. In those two caches, or if one does not hold, it refuses the item.

The lockfile alone is not enough: it says nothing about a key that someone saved inside a real package. The dates catch that. Tested: all 55 installs of the quick-relief lists pass in 11 seconds,
and 16 made-up cases (edited file, edited with the old date put back, added file, other version) behave as they should. A key written in the first 5 seconds would be missed.
**Inside `.venv` there is no exception:** 7 worktrees (6.1 GiB, nearly all `node_modules`) stay because of names like `certifi/cacert.pem`. A rule for them is not worth it now.

## 4. States of an item
The id is `<worktree name>-<first 8 of HEAD>-<run number>`. Working records are hints only: `~/.local/state/yaarian-offload/`. The deletion log is root's: `/var/lib/yaarian-offload/`.
**A log line is flushed to disk, with its folder, before the step it announces.**

| State | Moved on by | What exists where | After a crash here |
|---|---|---|---|
| **listed** | timer: `plan` | Report: size, reason; per top folder one hash over path, type, size, mode, mtime, ctime, inode | List again |
| **packed** | timer: `pack`, after two equal hashes at least 48 hours apart | `<id>.tar.gz` on Drive: files, the worktree's git entry, manifest with SHA-256 per file | No record means not packed, also after a quota error. New run number, never overwrite; the leftover is reported |
| **verified** | timer: `verify` | `VERIFIED.json` here and on Drive: path, HEAD, counts, manifest hash, MD5, Drive file id, tool commit, times | No marker means verify again |
| **held** | time, 7 days | Nothing new | Nothing to repair |
| **set aside** | the delete command, after the approval (section 6) | Folder renamed to `.offload-<id>` in the same root | Compare with the archive first. Complete and old path free: rename back, held again. Old path taken: leave both, report |
| **deleting** | the delete command, only after the full comparison | Files are going | The Drive copy was just proven. Only the same command with a new approval may finish; what is left must match the archive |
| **deleted** | the delete command | Files gone. **Git's entry, the branch and the archive stay** | Folder gone but log says "deleting": log it |
| **restored** | `restore` | A new empty folder; the archive stays | Restore into another new folder |
| **refused** | any step | Item and reason in the report | List again |

**The delete command, per item:** stop file; rules of sections 2 and 3 again; process check **as root**, because uid 1000 cannot see the open files of others; rename, without ever replacing something;
process check again; stream the archive from Drive and compare both ways (content, type, mode, modification time, link text; nothing missing, nothing extra); ctimes unchanged since the rename; delete
by open folder handle; log. Any failure renames it back. A file with extra attributes or access lists refuses the item.

**Why it never calls `git worktree remove`.** While the folder is set aside, someone can make a new worktree at the old path, and it takes over the same git entry. Tried in a made-up repository:

| Way to finish | New worktree at the old path meanwhile | Killed halfway |
|---|---|---|
| Own rename, then `git worktree remove` (revision 1) | **New ignored file and commit lost** | same |
| `git worktree move`, then `remove` of the set-aside path | Survives | Killed between its rename and its entry update it is the case above: after `git worktree repair` and `remove`, the **new worktree lost its entry** |
| **Own rename, own deletion, no git at all (chosen)** | Survives | Survives. Rename back works, and does nothing if the old path is taken |

The price: the entry stays, `git worktree list` shows it as "prunable", and its branch counts as used. The report names such entries. `git worktree prune` removes only entries whose folder is missing;
the orchestrator runs it when wanted. The tool never does. The set-aside folder is also never entered with git.

**What the tool may call:** `git` (`status`, `rev-parse`, `rev-list`, `cat-file`, `ls-files`, `ls-remote`, `for-each-ref`, `worktree list`), `gh pr list`, `docker ps` and `inspect`, `rclone` (`lsjson`, `rcat`, `cat`),
and Paseo's agent list, each with fixed arguments. Never a shell, or `rclone delete`, `move`, `sync`, `purge`. `git` runs with `GIT_OPTIONAL_LOCKS=0`, hooks, filters and `core.fsmonitor` off.

## 5. Every way this could lose data
| # | Danger | Guard | Test (made-up folders, stand-in for Drive) |
|---|---|---|---|
| 1 | A file changes while it is packed | Size, mtime, ctime, inode before and after each read; folder hashes after the pack | Write during the pack: no marker |
| 2 | A file changes after verification | Full comparison after the rename | Change one byte, set the old mtime back: refused, folder back |
| 3 | A program still writes through an open file | Check of folders **and** open files in `/proc`, as root; ctime check after the comparison | Child process holds a file: refused |
| 4 | **A new worktree at the old path** | Git is never called to finish; nothing at the old path is ever touched | New worktree (a) during the comparison, (b) after a kill: its ignored file and commit survive |
| 5 | Two runs at once, or a run beside the nightly backup | One `flock`; the timer run stops if `rclone` or `restic` runs | Start two: one does nothing |
| 6 | Wrong clock | 7 days since the archive's creation time on Drive, by the `Date` header of a Google reply. The local clock is not used | Local clock 8 days ahead: nothing eligible |
| 7 | Drive copy missing, trashed or changed before deletion | Exactly one file at the path, same id, size and MD5, then read in full just before deleting | Remove, trash, shorten, swap: each refused |
| 8 | **After deletion, Drive holds the only copy, and Drive empties its trash after 30 days** | **Weekly** listing of every "deleted" archive (there, not trashed, same MD5), no download. Every report shows its date; older than 10 days: warning, and no deletion | Stand-in trashes a file and removes it after 30 days: reported while it can be restored |
| 9 | The user's own Drive cleaner | Section 5.1 | Archive names against the cleaner's rules |
| 10 | Drive or its login missing, another account, the daily limit | An error or empty reply is "unknown", which stops. Folder id compared. Drive takes about 750 GB a day over **all** uploads of the user | Each command fails; same names with another folder id; quota error in the pack |
| 11 | MD5 matches but the file list is wrong | MD5 only proves the transfer. The comparison is archive against folder, both ways | Leave a file out of the pack: refused |
| 12 | Worktree used again after it was listed | HEAD, git log and folder hashes again; then the rename | Commit after listing: refused |
| 13 | Work that exists only here | "Unpublished" in section 3. The tool never deletes a branch | Unpushed, amended and `refs/worktree` commit; branch deleted on GitHub |
| 14 | A stale or reused approval | Section 6 | List of 8 days, run of 25 hours, second use, edited list: refused |
| 15 | A folder swapped for a link; hard links to files elsewhere | Deletion by open folder handle, same device. Deleting one name of a hard link leaves the other | Swap during the run; link outside: outside file unchanged |
| 16 | Strange names (line breaks, invalid UTF-8) | Names are bytes; JSON escapes them | Pack and restore such names |
| 17 | A log that is ahead of or behind the disk after a hard stop | Flush before each step; repair compares with the archive | Kill with the last log line removed: the missing files are noticed |
| 18 | An agent or pull request on a later page | Read all pages, compare with the total | Agent on page 2, pull request as entry 31: both refuse |

**File dates of git's own logs prove nothing about idleness:** all 561 had today's date, while their last entries go back to Dec 16. So the tool reads the entries and compares two of its own hashes.

### 5.1 The user's Drive cleaner (read, not run)
- **Strict junk** older than a day is trashed without asking: `.ds_store`, `thumbs.db`, `desktop.ini`; endings `.tmp`, `.part`, `.partial`, `.crdownload`, `.swp`; beginnings `~$`, `.~lock.`, `._`.
  Our names are only `<id>.tar.gz` and `<id>.VERIFIED.json`, with `[a-z0-9-]` in the id, so none can match.
- **`stale_large`** (1 GiB or more, over 2 years old) and **`duplicate`** (same MD5 and size) are only reported, and trashed if a person approves them. The id is inside each archive, so no two are identical.
- **It is a sleeping danger:** its nightly run fails today only because it does not find its own program. Repairing that switches the automatic trash on.
- **Fix (H4, before the first upload):** add `mlship/*`, `restic-wsl/*`, `archive/*` to `~/.config/gdrive-tools/protect.txt`, then make a new scan, because `delete` with an old report does not read
  that list again. Our delete command refuses to run without the `mlship/*` line.

## 6. The approval
Root writes the full list to `/var/lib/yaarian-offload/lists/` and shows its path. The summary (invented numbers):
```
Frees 41.7 GiB inside WSL. D: gets it back only after compacting.   Full list: /var/lib/yaarian-offload/lists/7f3a-91c2.txt
  38.4 GiB installed packages, 3.3 GiB other files. 234 worktrees, oldest Dec 16. 320 left out: task has an open pull request 174, ...
Look twice: 96 belong to a task that is not accepted, 5 have a pull request closed without merging, 12 have unusual files in data/
Drive copies checked: 234 of 234. Last weekly check: Jan 1. Last restore test: Dec 28, passed.
Type the code 7f3a-91c2 to delete exactly these, "without NAME" to take one off (gives a new code), or Enter to stop.
```
- **Two different things:** the list after S1 is only **shown** (H1). The yes that counts is the code typed at the deletion. So the installed version does contain deleting code before that yes, but S4b
  is installed only after the human has seen the first list. G1 and H1 in the spec need this wording from their owner.
- **Approved is** the hash over the full list (path, HEAD, manifest hash, archive MD5 and Drive id per item), the tool and the path list. The code is the start of that hash.
- **Valid** once, for a list at most 7 days old, and the run ends after 24 hours. Items not reached stay held, and their 7 days do not start again. An item that no longer passes is skipped. Nothing is added.
- **Why "take the recommendations" cannot stand in:** D-303 excludes it, and the code must be typed in the user's own terminal after their password. The orchestrator logs the approval afterwards.
- **Bearable:** one list when at least 50 GiB is ready, at most once a week, otherwise monthly if anything is ready (D-306).

## 7. Keeping agents out
**Barrier with a separate owner (root).** `/opt/yaarian-offload/<commit>/` and `/var/lib/yaarian-offload/` belong to root; others can only read. The human's steps (H3):
1. Run the short install command from the S5 note with `sudo`. It copies the one reviewed commit, compares its file hashes with the pull request, and sets the owner to root.
2. Enable the user timer for `plan`, `pack` and `verify`. It runs the installed copy, not the repository.
3. To delete: `sudo -k` (so that the password is asked), then `sudo /opt/yaarian-offload/current/offload delete`. The command checks its own hashes, writes root's log and does the file work as uid 1000.

**It stops** an agent changing the installed tool, its path list or the log by accident or on its own idea; an old or relayed "yes"; a deletion by a timer.
**It cannot stop** these, because agents run as the same user, `fraz79`:
- That user owns the files. **An agent can delete a worktree, or the Drive copy, without this tool.** dcg and the approval rules guard that, not this design.
- The user is in the group `docker`, which is as good as root. And `wsl.exe -u root`, started from WSL, normally gives root without a password (not tried).
- The user is in the group `sudo`. **Please check in your own terminal:** `sudo -k; sudo -n true`. No error means sudo needs no password, and then the barrier is worth little.
- dcg sees shell commands, not what a Python program deletes. The guards must be in the tool.

So it prevents mistakes, not an agent that means harm. **Without the barrier** the approval would be a file that any agent can write. Then S4 should not be built.

## 8. Triggers
| Trigger | Effect |
|---|---|
| Pull request merged or closed, none open for the task, idle 48 hours | The worktree can be packed |
| No pull request, HEAD on GitHub, its task accepted 7 days ago | Same (question 1). The task number comes from the folder name; no number means refused. **Today that is one worktree** |
| Daily timer, outside 02:00 to 04:00 | One run: weekly check if due, list, pack at most 100 GiB, verify |
| **D: under 200 GiB free** | A warning to the human: about 5 days are left; stop agents, compact what is free. The list does not change |

## 9. How the space returns to D:
- **Deleting inside WSL does not shrink the disk file.** **Nor does it reliably stop the growth:** at 03:00 the file had grown by 6.2 GiB
  during a test that wrote about 6.6 GiB, although about 47 GiB was free inside. Only a compaction can be counted on.
- **Compacting shrinks it.** Microsoft: `compact vdisk` needs a dynamically expanding disk that is detached or attached read-only. So WSL is off and all agents are stopped.
- **Today** at most 46.8 GiB; after the first list at most about 88 GiB. Less if the free space is scattered.
- **Sparse disk: no.** Installed is WSL 2.7.14. Release 2.5.6 put sparse disks behind `--allow-unsafe` because of possible data corruption (microsoft/WSL issue 13075). Release 3.0.2 calls them experimental, and
  its pull request 41726 says that `--set-sparse true` then works without that flag. **The old `run_compact.ps1` ends with exactly that line. Remove it.**

**Steps for the user (S6),** when at least 50 GiB is free inside:
1. Agents stopped, work pushed, ledger published, no upload or backup running, containers stopped. Write down `df -B1 / /mnt/d`.
2. In `run_compact.ps1` and `diskpart_compact.txt`, replace the old C: path with `D:\WSL\Ubuntu\ext4.vhdx`, and remove the `--set-sparse` line.
3. Optional, the first time: with WSL shut down, copy the disk file to C: (774 GiB free, 607 needed).
4. Run the script from Windows as administrator, without sleep or interruption. Then start WSL, run `git fsck` in the main checkout, and compare `df` with step 1.

## 10. The nightly restic job
It shares nothing with this tool, so S6 describes it in its own note. What that note must keep: store the password outside this computer **first**; protect `restic-wsl/*`; `check --read-data` and a restore test on
the Drive repository; write straight to Drive; 7 good nights; a second restore test; only then ask H5. Also: its database dump looks for `yaarian-postgres`, but the container is `yaarian-postgres-1`.

## 11. Slices
| Slice | Content | Lines (estimate) | Tests (section 5) |
|---|---|---|---|
| S1a | Path list and refusals (sections 2 and 3), and the proof below | 400 | 3, 13, 18, every refusal |
| S1b | Sizes, folder hashes, report. **First list to the human** | 300 | 15, 16, odd file in `data/`; 100,000 files keep the records small |
| S2a, S2b | Pack with manifest; verify and marker | 300 each | 1, 5, 10; 7, 11, killed at each step |
| S3 | Restore, compare, weekly check | 300 | 8, 16. **Rehearsal on real data** |
| S5 | Install, hash check, timer for list, pack and verify, clock, warning | 300 | 6, changed tool or path list |
| S4a | All checks for deletion, prints "would delete". No deleting code | 350 | 2, 7, 12, 14 |
| S4b | Rename, compare, delete, log, repair | 350 | 2, 3, 4, 15, 17, killed at each step |
| S6 | Section 9 as instructions; the restic note | text | the user does them |

- **S1 proves that it is harmless:** it runs in `bwrap --ro-bind / /` with only the report folder writable. Tests: an audit hook fails on remove, rename, link, chmod, truncate or writing elsewhere; stand-ins for
  `git`, `gh`, `docker` and `paseo` accept only the listed arguments; the made-up tree and its `.git` are equal before and after; the `ast` module finds no deleting or uploading call; each guard removed once turns a test red.
- **Order:** S5 before S4, so that deleting code never exists without its barrier. H4 comes before the first real upload in S2a.

## 12. Questions for the human
1. **Review and design worktrees without a pull request (119, 21.3 GiB): include them?** (a) **Recommended: yes**, 7 days after their task is accepted. (b) They stay.
2. **The barrier.** (a) **Recommended:** root owns the tool and you start each deletion with your password; the gaps in section 7 stay. (b) Also a separate Linux user for agents: stronger, but a larger task. (c) None:
   then no deleting part is built.
3. **Is the restic password stored outside this computer?** (a) Yes. (b) No: **recommended to do now**, in a password manager. Never send it to an agent.
4. **Start a task for fewer `node_modules` copies?** (a) **Recommended: yes.** They are 90% of this project's space. (b) No.
5. **How much of this tool do you want?** Without `node_modules`, all worktrees together hold 17 GiB. (a) **Recommended:** build S1 (the list) now, and decide on S2 to S4 when question 4 and the quick relief are
   answered. (b) Build everything now.

## 13. Not verified
- How many local branches exist only here (dcg blocked the command). Which program rewrote the git logs. Whose the seven unnamed Docker volumes are. Whether files carry extra attributes.
- `sudo`, `wsl.exe -u root`, root through Docker, `bwrap`: not tried by me. Free space on Drive, the rights of the `GDrive_5TB_write` login, the speed of reading back.
- How much freed space Linux reuses before the disk file grows (one observation, section 9), and how much compacting returns. The 30 days of Drive's trash and `bwrap` come from the reviewer, the 750 GB a day from the plan and the reviewer.
- The three ways to finish were tried once each, with git 2.53, by setting up the state after a crash, not by killing git. S4b must repeat them as tests.

## 14. Findings of the review
| Finding | Answer |
|---|---|
| F-1 | Done: git is never called to finish (section 4), row 4 |
| F-2 | Done with a different rule: lockfile **and** dates in `node_modules`; no exception in `.venv` |
| F-3, F-4 | Done: section 3 "open pull request"; weekly check, row 8 |
| F-5 | Done differently: no bundle, such a worktree is refused; private refs and hidden files are checked |
| F-6, F-7, F-8 | Done: dates in section 1; one sentence each in section 6, the spec's owner still has to change G1 and H1; root writes the list, "without NAME", "look twice" |
| F-9, F-10, F-11 | Done: section 11; `data/` named in the report; all pages, process check as root |
| F-12, F-13 | Done: Drive folder id; flush, repair by comparison, modification times, extra attributes refuse |
| F-14 | Done, but the 3.0.2 statement stays, with its source: pull request 41726 says it. The 750 GB is in row 10 |
| F-15 | Done: one hash per top folder, one warning, one outside clock, "approved" is no state, restic in its own note. Four lines on restic stay, or its order would be written nowhere |
