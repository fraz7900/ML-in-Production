# T-046 design note: moving finished work to Google Drive (S0)

Basis: `tasks/T-046.md` (its eight guarantees, G1 to G8 here), D-303, and section 6 of the plan. Measured 2026-12-23, 02:03 to 02:15 EST, read only. 1 GiB = 1.074 GB.

## 0. The design in short
1. **One kind of item: a whole finished worktree.** Not single files, not the main checkout, not shared caches.
2. **Listing, packing and checking run by themselves. Deleting never does.** The human starts it in their own terminal, for one exact list.
3. **The delete command trusts no marker.** For each item it reads the Drive copy again and compares it with the disk just before removing it.
4. **Everything in an item is archived, `node_modules` too.** That is about 20 GiB of upload for the first list and needs no exception to G2.
5. **This tool alone cannot keep D: free at this week's pace** (section 1). Fewer copies of `node_modules` are needed too.

## 1. Facts
| What | Value | Command |
|---|---|---|
| Free on D: | 329.6 GiB (353.9 GB) | `df -B1 /mnt/d` |
| WSL disk file | 606.8 GiB (651.6 GB) | `stat -c %s /mnt/d/WSL/Ubuntu/ext4.vhdx` |
| Used in WSL | 560.0 GiB, so compacting returns at most 46.8 GiB today | `df -B1 /` |
| Worktrees registered | 561: 554 in the worktree folder, 6 in `~/projects`, 1 nested | `git worktree list --porcelain` |
| All of these together | **168.8 GiB, 14.2 million files** | own `lstat` scan, every one read to the end |
| of it `node_modules` | **151.5 GiB** | same |
| `data/`; Android builds; `.venv`; tool caches; the rest | 5.9; 3.2; 2.2; 0.7; 5.2 GiB | same |
| Main checkout; ledger; four other checkouts (in the total) | 994 MiB (`.git` 576); 45 MiB; 297 to 313 MiB each | `du -sh` |
| Docker, all projects; restic copy on D: | images 0.65 GB, volumes 2.25 GB; 627 MiB | `docker system df`; `du -sh` |

The plan said Yaarian "is probably not the big part". It is about 30% of everything used in WSL. In the next table, last use is the newest entry in the
worktree's own git log, and published means that HEAD is reachable from a branch on GitHub (`git ls-remote`, no fetch).

| Group (first match wins) | Worktrees | GiB |
|---|---|---|
| Other checkouts in `~/projects` | 6 | 0.9 |
| Open pull request | 24 | 15.6 |
| HEAD not published | 26 | 5.0 |
| Changed or untracked files | 21 | 8.0 |
| Clean and published, used in the last 48 hours | 143 | 55.8 |
| **Clean, published, idle 48 hours, pull request merged or closed** | **176** | **50.6** |
| **Clean, published, idle 48 hours, never had a pull request (reviews, designs)** | **165** | **32.9** |

By pull request alone: 262 merged, 25 closed, 24 open, 250 none. **The first list is at most 341 worktrees and 83.5 GiB**; section 3 takes some out.

**Growth.** Worktrees last used Dec 19 to 22 hold 150 GiB: about 38 GiB a day from this project. The disk file grew from 553 GiB (plan, Dec 22) to 607.
- At 38 GiB a day, D: is full in about 9 days. A 7-day hold alone means about 260 GiB waiting.
- The disk file may grow to 1 TiB, 417 GiB more, but D: has 330. **D: fills up while Linux still shows free space.**
- pnpm would have shared the packages, but the human stopped it (D-101). A new task for fewer `node_modules` copies is worth more than any setting here.

## 2. The exact path list
One root, written into the tool and covered by its hash: `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/`. An item is a **direct child** of it. All must hold:
1. `git worktree list` of `/home/fraz79/projects/paseo-trial-repo` names it. All 554 folders were registered; none was extra.
2. Its `.git` is a plain file that points into that repository's `.git/worktrees/<id>`, and that entry's `gitdir` points back.
3. The main repository's `origin` is exactly `https://github.com/fraz7900/ML-in-Production.git`.
4. `realpath` of the item equals its path, so neither it nor a parent is a link. Owner is uid 1000.
5. Every folder inside has the item's device number, and `/proc/self/mountinfo` shows no mount at or below it. Today there is none.

**Links inside** are never followed: files are opened with `O_NOFOLLOW` relative to an open folder, and a link is stored as text. A link that leads out refuses the
item, except `.venv/bin/python*`. Outside `node_modules` and `.venv`, 3 worktrees have such links (36, all to uv's Python).
**Not on the list:** the main checkout, the ledger, the four other checkouts, the rest of `~/.paseo-trial`, Docker, `~/Android`, `~/.npm`, `~/.gradle`, `~/.cache`.
`~/projects/t007-parked-artifacts` (853 MiB) and `paseo-ml-ship` (268 MiB) have no git remote, so nothing proves whose they are.

## 3. Classes
Checked in this order; the first match wins. **No match means refused.**

| Class | Rule a program can check | Real example and size |
|---|---|---|
| **Never** | Outside section 2, or an untracked or ignored file with a protected name (below) | n8n volumes; main checkout |
| **Hot** | On the keep list; open pull request; HEAD unpublished; changed or untracked file; process, container or agent in it; nested repository; idle under 48 hours | `t-046-offload`; 24 with an open pull request, 15.6 GiB |
| **Cold** | Passes section 2, all ignored names are known, and a trigger in section 8 covers it | up to 341 worktrees, 83.5 GiB |
| **Regenerable** | A **label** in the report, not a way to skip the archive: `node_modules`, `.venv`, `dist`, `__pycache__`, `.mypy_cache`, `.ruff_cache`, `.pytest_cache`, `.hypothesis`, `.coverage`, Android `build`, `.cxx`, `.gradle` | 77.8 of the 83.5 GiB |

- **Known ignored names:** the regenerable ones plus `data/`. Any other refuses the item. Today that is one: `t-022-pnpm` (`apps/mobile/android/`).
- **Keep list**, in the hashed path list: every `t-022*` worktree. The human ordered that evidence kept (D-101), although its pull request is closed.
- **Nested repository** (a `.git` below the top): it may hold commits that exist nowhere else. `t-029-s5b` contains a whole worktree in `data/s5b/main` with an
  untracked test. Seven worktrees have one, four of them among the 341. Some are only uv's cache folders; they stay too.
- **Protected names, decided without opening a file:** `.env*`, `*.env`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*.jks`, `*.keystore`, `*.kdbx`, `id_rsa*`, `id_ed25519*`,
  `id_ecdsa*`, `*credentials*`, `auth.json`, `hosts.yml`, `rclone.conf`, `.netrc`, `.pypirc`, `.npmrc`, `*token*.json`, `*secret*`, `*password*`, `*keypair*`,
  `*_history`, `*.jsonl`, and any folder `.ssh`, `.aws`, `.gnupg`, `.claude*`, `.codex*`. They apply to **untracked and ignored** files. A tracked, unchanged file is on
  GitHub already: `.npmrc` is tracked in 532 worktrees.
- **One exception, by exact path ending:** `certifi/cacert.pem` inside `site-packages`, a public file. Without it most worktrees with a `.venv` would probably be refused.
  Approved with H2. A match inside `node_modules` refuses the item too; how many there are is not measured, and S1 will show it.
- **Smaller than the plan on purpose:** briefs, diffs and reports in the main checkout are about 100 MiB in all. They stay.

## 4. States of an item
The id is `<worktree name>-<first 8 of HEAD>-<run number>`. Working records are hints only: `~/.local/state/yaarian-offload/`. The deletion log is root's: `/var/lib/yaarian-offload/`.

| State | Moved on by | What exists where | After a crash here |
|---|---|---|---|
| **listed** | timer: `plan` | Report: size, reason, fingerprint (path, type, size, mode, mtime, ctime, inode of every entry) | List again |
| **packed** | timer: `pack`, after two equal fingerprints at least 48 hours apart | `<id>.tar.gz` on Drive: files, the worktree's git entry, manifest with SHA-256 per file | No record means not packed. New run number, never overwrite; the leftover is reported |
| **verified** | timer: `verify` | `VERIFIED.json` here and on Drive: path, HEAD, counts, manifest hash, MD5, Drive file id, tool commit, times | No marker means verify again |
| **held** | time, 7 days | Nothing new | Nothing to repair |
| **approved** | **the human**, by typing the code (section 6) | Root's log: hashes of list, tool and path list, time | The approval ends with the command; items not yet deleted are held again |
| **set aside** | the delete command | Folder renamed to `.offload-<id>` in the same root, noted in root's log first | Nothing is lost. The next run renames it back if the old path is free, and otherwise stops and reports |
| **deleting** | the delete command, only after the full comparison | Noted in root's log before the first file goes | The Drive copy was just proven. Only the same command with a new approval may finish; what is left must match the archive |
| **deleted** | the delete command | Files gone, `git worktree remove` done, branch and archive stay | Folder gone but log says "deleting": finish the git entry, log it |
| **restored** | `restore` | A new empty folder; the archive stays | Restore into another new folder |
| **refused** | any step | Item and reason in the report | List again |

**Order inside the delete command, per item:** stop file; rules of sections 2 and 3 again; rename; process check again; stream the archive from Drive and compare both ways
(content, type, mode, link text; nothing missing, nothing extra); ctimes unchanged since the rename; delete; log. Any failure renames it back.
The rename closes the gap between checking and deleting: an agent that returns finds no folder, instead of losing work.

**What the tool may call:** `git` (`status`, `rev-parse`, `rev-list`, `ls-remote`, `worktree list`, `bundle create`; when deleting also `worktree remove` without
`--force`), `gh pr list`, `docker ps` and `inspect`, `rclone` (`lsjson`, `rcat`, `cat`), and Paseo's agent list. Never a shell, `rm`, `git worktree prune`, or `rclone delete`, `move`,
`sync` or `purge`. `git` runs with `GIT_OPTIONAL_LOCKS=0`, hooks and `core.fsmonitor` off, because a worktree's settings can start programs.

## 5. Every way this could lose data
| # | Danger | Guard | Test (made-up folders, stand-in for Drive) |
|---|---|---|---|
| 1 | A file changes while it is packed | Size, mtime, ctime, inode before and after each read; full fingerprint after the pack | Write during the pack: no marker |
| 2 | A file changes after verification | Full comparison after the rename | Change one byte, set the old mtime back: refused, folder back |
| 3 | A program still writes through an open file | Check of folders **and** open files in `/proc`; ctime check after the comparison | Child process holds a file: refused |
| 4 | Two runs at once | One `flock` for all commands; a second run exits | Start two: one does nothing |
| 5 | It meets the nightly backup or an upload | The timer run stops if `rclone` or `restic` runs or `wsl-backup.service` is active | Fake process: no run |
| 6 | Wrong clock | 7 days by the local clock **and** by the `Date` header of a Google reply; Drive's creation time (`btime`) must agree. Over 5 minutes apart: stop | Clock 8 days ahead: nothing eligible |
| 7 | Drive copy missing, trashed or changed later | Exactly one file at the path, same id, size and MD5, then read in full just before deleting | Remove, trash, shorten, swap: each refused |
| 8 | The user's own Drive cleaner | Section 5.1 | Archive names against the cleaner's rules |
| 9 | Drive or its login missing, or the daily limit reached | An error or empty reply means "unknown", which means stop | Each command fails or returns nothing |
| 10 | MD5 matches but the file list is wrong | MD5 only proves the transfer. The comparison is archive against folder, both ways | Leave a file out of the pack: refused |
| 11 | Worktree used again after it was listed | HEAD, git log and fingerprint again; then the rename | Commit after listing: refused |
| 12 | Hard links to files elsewhere | Deleting one name leaves the other. Counted as "frees 0" (1.4 GiB today) | Link outside the item: outside file unchanged |
| 13 | The branch exists only here | HEAD and branch tip reachable from GitHub now, checked live; unknown commit means refused. The tool never deletes a branch | Unpushed commit; branch deleted on GitHub |
| 14 | Commits only in the worktree's git log (amended, reset) | Added to the archive as a git bundle, which verification reads | Amend, pack, restore, find the old commit |
| 15 | Ignored files that `git worktree remove` deletes silently | Archived and compared; the folder is already empty when git is called | Ignored cold file is in the archive |
| 16 | A stale or reused approval | It lives only as long as the command; the list is at most 7 days old | Old list, second use, edited list: refused |
| 17 | A folder swapped for a link during deletion | Deletion by open folder handle, never by path text; same device | Swap during the run: outside file unchanged |
| 18 | Strange names (line breaks, invalid UTF-8) | Names are bytes; JSON escapes them | Pack and restore such names |
| 19 | After deletion, Drive holds the **only** copy | Monthly check of every "deleted" archive (there, not trashed, same MD5) and one restore | Remove one: the check reports it |
| 20 | Idle agent without a process, or a stopped container | Paseo's agent list and `docker ps -a` must answer and not name the folder. Five stopped containers point to four worktrees today | No answer, or folder named: refused |

**File dates do not prove that a worktree is idle.** All 561 git log files had today's date, because something rewrote them, while their last entries go back to Dec 16.
That is why the tool compares two of its own fingerprints, 48 hours apart.

### 5.1 The user's Drive cleaner (read, not run)
- **Strict junk** older than a day is trashed without asking (at most 500 files or 50 GiB a run): `.ds_store`, `thumbs.db`, `desktop.ini`; endings `.tmp`, `.part`, `.partial`,
  `.crdownload`, `.swp`; beginnings `~$`, `.~lock.`, `._`. Our names are only `<id>.tar.gz` and `<id>.VERIFIED.json`, with `[a-z0-9-]` in the id, so none can match.
- **`stale_large`** (1 GiB or more, over 2 years old) and **`duplicate`** (same MD5 and size, all but the oldest) are only reported, and trashed if a person approves them.
  Our large archives would be reported after two years. The id is inside each archive, so no two are identical.
- **It is a sleeping danger:** its nightly run fails today only because it does not find its own program. Repairing that switches the automatic trash on.
- **Fix (H4, before the first upload):** add `mlship/*`, `restic-wsl/*`, `archive/*` to `~/.config/gdrive-tools/protect.txt` (`*` covers deeper folders too). Then make a new
  scan, because `delete` with an old report does not read that list again. Our delete command refuses to run without the `mlship/*` line.

## 6. The approval
The human sees a short summary (invented numbers here), and the full list as a file:
```
Frees 61.4 GiB inside WSL. D: gets it back only after compacting.
  58 GiB can be rebuilt (npm ci), 3.4 GiB is only in the archive
  212 finished worktrees, oldest Dec 16, newest Dec 21. 129 left out: unpublished 26, ...
Largest: t-019-1d 1.1 GiB (merged), t-014-pr79 0.9 GiB (merged) ...
Drive copies checked: 212 of 212, oldest 9 days. Last restore test: Dec 28, passed.
Type the code 7f3a-91c2 to delete exactly these, or press Enter to stop.
```
- **Approved is** the hash over the full list (path, HEAD, manifest hash, archive MD5 and Drive id per item), the tool and the path list. The code is the start of that hash.
- **Valid** for that one run, at most 24 hours. An item that no longer passes is skipped and stays. Nothing is ever added.
- **Why "take the recommendations" cannot stand in:** D-303 excludes it, and the code must be typed in the user's own terminal after their password. A chat message or a line in
  the decision log is not an input to the tool. The orchestrator logs the approval afterwards.
- **Bearable:** one list when at least 50 GiB is ready, at most once a week, otherwise monthly if anything is ready.

## 7. Keeping agents out
**Barrier with a separate owner (root).** `/opt/yaarian-offload/<commit>/` and `/var/lib/yaarian-offload/` belong to root; others can only read. The human's steps (H3):
1. Run the short install command from the S5 note with `sudo`. It copies the one reviewed commit, compares its file hashes with the pull request, and sets the owner to root.
2. Enable the user timer for `plan`, `pack` and `verify`. It runs the installed copy, not the repository.
3. To delete: `sudo -k` (so that the password is asked), then `sudo /opt/yaarian-offload/current/offload delete`. The command checks its own hashes, writes root's log and does the
   file work as uid 1000, so a mistake cannot touch system files. It needs no second Drive login.

**It stops** an agent changing the installed tool, its path list or the log by accident or on its own idea; an old or relayed "yes"; a deletion by a timer.
**It cannot stop** these, because agents run as the same user, `fraz79`:
- That user owns the files. **An agent can delete a worktree, or the Drive copy, without this tool.** dcg and the approval rules guard that, not this design.
- The user is in the group `docker`, which is as good as root. And `wsl.exe -u root`, started from WSL, normally gives root without a password (not tried).
- The user is in the group `sudo`. **Please check in your own terminal:** `sudo -k; sudo -n true`. No error means sudo needs no password, and then the barrier is worth little.
- dcg sees shell commands, not what a Python program deletes. It will not stop this tool, so the guards must be in the tool.

So it prevents mistakes and forgotten rules, not an agent that means harm. For that, agents need their own Linux user without `docker` and Windows access.
**Without the barrier** the approval would be a file that any agent can write. Then S4 should not be built.

## 8. Triggers and the floor
| Trigger | Effect |
|---|---|
| Pull request merged or closed, idle 48 hours | The worktree can be packed |
| No pull request, HEAD on GitHub, its task accepted 7 days ago | Same (question 3). The task number comes from the folder name; no number means refused |
| Daily timer, outside 02:00 to 04:00 | One run: list, pack at most 100 GiB, verify |
| **D: under 200 GiB free** | The same run now, same list, and a message to the human |
| **D: under 100 GiB free** | The message also says: stop agents, compact what is already free |

The plan's floor of 100 GiB is less than 3 days at 38 GiB a day; 200 GiB is about 5. Both are shorter than the 7-day hold, **so the floor is a warning, not a rescue**.
A milestone trigger is not needed: builds and recordings inside worktrees move with them.

## 9. How the space returns to D:
- **Deleting inside WSL does not shrink the disk file.** Linux reuses the freed space, so the file should stop growing for a while. That alone helps D:.
- **Compacting shrinks it.** Microsoft: `compact vdisk` needs a dynamically expanding disk that is detached or attached read-only. So WSL is off and all agents are stopped.
- **Today** at most 46.8 GiB; after the first list at most about 130 GiB. Less if the free space is scattered.
- **Sparse disk: no.** Installed is WSL 2.7.14. Release 2.5.6 put sparse disks behind `--allow-unsafe`; the message says "due to potential data corruption" (microsoft/WSL issue
  13075). Release 3.0.2 drops the flag but still calls it experimental. **The old `run_compact.ps1` ends with `--set-sparse true`: after a WSL update that line would work.**

**Steps for the user (S6),** when at least 50 GiB is free inside, together with any other clean-up they plan:
1. Agents stopped, work pushed, ledger published, no upload or backup running, containers stopped. Write down `df -B1 / /mnt/d`.
2. In `run_compact.ps1` and `diskpart_compact.txt`, replace the old C: path with `D:\WSL\Ubuntu\ext4.vhdx`, and remove the `--set-sparse` line.
3. Optional, the first time: with WSL shut down, copy the disk file to C: (774 GiB free, 607 needed).
4. Run the script from Windows as administrator, without sleep or interruption. Then start WSL, run `git fsck` in the main checkout, and compare `df` with step 1.

## 10. The nightly restic job (the user's own; described, not changed)
Today `backup.sh` writes to `/mnt/d/backups/restic-wsl`, copies that to `GDrive_5TB_write:restic-wsl`, and on most nights checks only the copy on D:. New order:
1. **The password first.** The Drive copy opens only with `~/.config/restic/password`, which the user's upload leaves out. Stored nowhere else, it is lost with the disk.
2. Protect `restic-wsl/*` (5.1). Run `restic check --read-data` on the Drive repository, restore its latest snapshot into a new empty folder, compare with the sources.
3. In `backup.sh`: step 3 writes to the Drive repository, step 4 (the copy) goes, step 5 checks the Drive repository. A failed night must still show the Windows message.
   In the same change: the dump looks for `yaarian-postgres`, but the container is `yaarian-postgres-1`. The newest dump is from Dec 19.
4. After 7 good nights, restore again from a snapshot written directly to Drive. Only then ask H5: delete the copy on D:. It frees 0.6 GiB, so there is no hurry.

**The cost:** no second copy, and no backup on a night without internet. The job covers the main checkout, not the worktrees.

## 11. Slices checked
About 400 lines with tests is too tight for S1, S2 and S4, so split them. Python standard library only, no new package.

| Slice | Content | Lines (estimate) | Tests (numbers from section 5) |
|---|---|---|---|
| S1a | Path list and refusals (sections 2 and 3) | 400 | 3, 13, 20, every refusal |
| S1b | Sizes, fingerprint, report. **First list to the human** | 300 | 12, 18, same list below the floor |
| S2a | Pack: archive, manifest, git bundle | 350 | 1, 5, 9, 14 |
| S2b | Verify and marker | 300 | 7, 10, killed at each step |
| S3 | Restore, compare, monthly check | 300 | 14, 18, 19. **Rehearsal on real data** |
| S5 | Install, hash check, timer for list, pack and verify, floor, clock | 300 | 4, 6, changed tool or path list |
| S4a | All checks for deletion, prints "would delete". No deleting code | 350 | 2, 6, 7, 11, 16 |
| S4b | Rename, compare, delete, log, repair | 350 | 2, 3, 15, 17, killed at each step |
| S6 | Sections 9 and 10 as instructions | text | the user does them |

- **Order changed:** S5 before S4, so that deleting code never exists without its barrier. H4 comes before the first real upload in S2a.
- **Was missing:** worktrees without a pull request, nested repositories, the keep list for D-101, idle agents, containers, the monthly check, and that D: fills before Linux does.
- **Where the spec wins over the plan:** unpushed branches are refused, not archived; regenerable files are archived; one approval per list.

## 12. Questions for the human
1. **Files that can be rebuilt (77.8 of the first 83.5 GiB): archive them too?** (a) **Recommended: yes.** About 20 GiB of upload that is probably never needed (estimate: one
   worktree's packages, 75,317 files, packed to 232 MB in 21 seconds), then about 9 GiB a day at this week's pace. The first list takes about 50 minutes plus reading back: your own
   backup sent 107 GB of this folder in 101 minutes. (b) No, an exception to guarantee 2. That saves the upload, but a file that was not rebuildable (a hand-made fix in a package, a
   result in the wrong folder, a package removed from npm) is gone for good.
2. **How often a list?** (a) **Recommended:** at 50 GiB, at most weekly, otherwise monthly. (b) Monthly only: about 1,100 GiB could pile up at this week's pace. (c) Only when D: is low.
3. **Review and design worktrees without a pull request (165, 32.9 GiB)?** The spec names only merged or closed ones. (a) **Recommended: include them**, 7 days after their task is
   accepted. (b) They stay.
4. **The barrier.** (a) **Recommended:** root owns the tool and you start each deletion with your password; the gaps in section 7 stay. (b) Also a separate Linux user for agents:
   stronger, but a larger task that affects their Docker tests. (c) No barrier: then no deleting part is built.
5. **Is the restic password stored outside this computer?** (a) Yes. (b) No: **recommended to do now**, in a password manager. Never send it to an agent.
6. **Start a task for fewer `node_modules` copies?** (a) **Recommended: yes.** Without it this tool at best keeps pace. (b) No.

## 13. Not verified
- How many local branches exist only here, and a strict pass over key-like names: dcg blocked that command (rule `windows.filesystem:windows-filesystem-semantic-unverified`).
- Names inside `node_modules` and `.venv`; Paseo's agent list (the command was denied); which program rewrote the git log files; whose the seven unnamed Docker volumes are.
- Five of the 222 GitHub branches are not in the local copy, so "unpublished" may be slightly too high.
- `sudo`, `wsl.exe -u root` and root through Docker: not tried. Free space on Drive, the rights of the `GDrive_5TB_write` login (its settings hold a token), the speed of reading back.
- That Linux reuses freed space without growing the disk file, and how much compacting really returns. Microsoft's page on WSL disk space does not describe shrinking.
- `git worktree remove` after the rename: worked once in a small test repository (git 2.53), branch kept. S4b must test it fully.
- Growth rests on four busy days and one comparison with the plan. Sizes were taken while agents were working.
