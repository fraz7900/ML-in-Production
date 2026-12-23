Section 6 of plan-v2/execution-plan.md (revision 3, 2026-12-22), copied for T-046. Facts marked [V] are of that day.

## 6. Moving data off the computer

I read "D drive" as **Google Drive**, because WSL already lives on D:. Please confirm (Q10).

### 6.1 Three facts that shape this

1. **Deleting inside WSL does not free D:.** The disk file `D:\WSL\Ubuntu\ext4.vhdx` is 553 GiB and only 500 GiB is used, so compacting today would return at most about 53 GiB [V]. Linux shows 456 GB free, but D: has only 384 GB.
2. **Yaarian is probably not the big part.** The main checkout is about 1 GB and Docker data about 2.4 GB [V]. The 470 worktrees could not be measured while the backup runs [?]; 114 still have `node_modules` [V]. Other projects hold most of the space and need their own approval.
3. **`auto_archive.py` does not archive files.** It archives idle *agents* when memory is low [V]. Do not build the offload on it.

### 6.2 What happens to each kind of file

| Class | Yaarian examples | Treatment |
|---|---|---|
| **Regenerable** | In closed worktrees: `node_modules`, `.venv`, `.mypy_cache`, `.ruff_cache`, `.pytest_cache`, Android build output, `data/npm-cache` | Delete without archiving |
| **Cold** | `data/pr*.diff`, finished briefs, review reproductions of accepted tasks, test logs, old app builds, phone-run recordings, unpushed branches of closed work | Archive, verify, hold 7 days, delete |
| **Hot** | Main checkout and `.git`, ledger, worktrees of open PRs, active briefs, development database, Android SDK, `ship/decisions.md` | Keep |
| **Never archived or deleted by this tool** | Login files, `.env*`, keys, tokens, agent transcripts and shell history (may contain keys), anything outside the approved list, n8n's volumes, other projects | Leave alone |

Shared caches (`~/.cache` 36 GB, `~/.npm` 3.6 GB, `~/.gradle` 4.3 GB) serve other projects too. Clear them only with their own tools and a separate yes.

### 6.3 Triggers

| Trigger | Makes eligible |
|---|---|
| PR merged or closed, its head is on GitHub, no agent uses the worktree, idle 48 hours | That worktree's regenerable files, then the worktree |
| Task accepted for 7 days | Its briefs, diffs, logs and reproductions |
| Milestone accepted | Old builds and recordings, except the latest passing run |
| D: under 100 GB free | Runs the same pass early. **Never widens the scope** |

**31 worktrees hold commits that are on no GitHub branch** [V, before today's fetch], including the four in section 1.2. Each must be pushed or saved as a git bundle first. The tool refuses any worktree with an unpublished commit or uncommitted files.

### 6.4 The process

```
PLAN (list only) -> PACK (stream to Drive) -> VERIFY -> VERIFIED.json -> HOLD 7 days -> recheck -> DELETE -> log
```

- **Pack:** stream straight to `GDrive_5TB_write:mlship/yaarian-offload/<date>/<task>.tar.gz`. Nothing is staged on D:.
- **Verify, all required:** `tar` exits 0; Drive's MD5 equals the MD5 of the stream; the archive is read back from Drive and every file's SHA-256 matches the list. **"Changed while reading" is not verified.**
- **`VERIFIED.json`**, saved locally and on Drive: source path, git commit, file count, bytes, hash of the file list, archive MD5, Drive path, tool version, time.
- **Delete** only if the marker is valid, the source still matches the list, and the Drive copy still has the same MD5. Before removing a worktree, run `git status --porcelain --ignored` and refuse if any ignored or untracked file is outside the Regenerable list: plain `git worktree remove` silently deletes ignored files, including cold files and `.env*`. Then use it without `--force`.
- **Restore:** download, check the MD5, unpack into a new empty folder, check the file list, then run `git worktree add` at the recorded commit and `npm ci`. Log in again; keys are never in the archive. **Rehearse one restore before the first delete, and one each month.**

### 6.5 Tools to reuse

| Tool | Use | Caution [V] |
|---|---|---|
| `shipctl store push / verify / pull` | Single large files that reports cite (app builds, recordings). Records SHA-256 | It does not delete local files |
| `agent-scratch-clean` | Its path checks: own worktree, ignored files only, no links, same disk | Limited to `data/` and `.review-scratch`; keep that limit for agents |
| `drive-moves/wsl/backup.sh` | Streaming and MD5 pattern | On a rerun it skips items marked CHANGED, so those need a fresh archive before any delete |
| `gdrive-archive` | Not for this: `rclone move` removes the source with no hold period or marker | Its nightly job has not succeeded since Dec 14, and its only registered project folder has been deleted |
| `wsl-backup/archive_to_drive.sh` | Its byte-for-byte comparison | By default it stages on D: |

Before use, add `mlship/*`, `restic-wsl/*` and `archive/*` to `~/.config/gdrive-tools/protect.txt`, because a weekly job may trash "junk" files on Drive.

**One approval, exact scope (Q11).** The human approves one tool version (by git commit), the path list, the classes above and the 7-day hold. It covers nothing else. Agents cannot edit the tool or its list. A stop file halts it. The first two runs only list, and the first real run is watched. **If dcg blocks a step, the tool stops and the human decides.** It must not use another delete method to get past the block.

### 6.6 The two backups running now

**The Drive upload (`wsl-drive-backup`). Act tonight.** Its exclusion list is missing files that exist here [V, names only; contents not read]:
- `~/.config/restic/password`, which unlocks the encrypted backup stored **on the same Drive**
- `~/.config/gcloud/credentials.db` and `access_tokens.db`
- `~/.paseo-trial/daemon-keypair.json`, `~/.claude-science/encryption.key`, `~/.docker/config.json`
- `*.key` files in the `~/.claude-account*/sessions/` folders

The script uploads `projects/` first, and at 5:52 PM it was still there, so these had not gone up. **Recommendation:** the operator extends the exclusions and restarts it before it reaches the home folders. It resumes by design.

**The nightly job (`wsl-backup.timer`, next run Dec 23, 2:34 AM)** [V: script, log]:
- It writes an encrypted copy to `/mnt/d/backups/restic-wsl` (627 MB), then copies that to Drive. Last night took 44 seconds. It covers Yaarian work and settings only, and excludes secrets.
- **The D: copy no longer adds safety,** because WSL now sits on the same disk. It also goes against your wish.
- **Collision tonight is minor for speed.** The real risk is Google's upload limit of about 750 GB a day: about 375 GB went up earlier, and this backup is about 443 GB. The nightly Drive step could fail.
- **Its database dump is always skipped.** It looks for `yaarian-postgres`, but the container is `yaarian-postgres-1`. Only test data is affected today; fix it before real users exist.

**Recommendation:** let it run tonight, since it is the only backup that already includes `paseo-trial-repo`. After the Drive upload finishes: (1) make restic write directly to Drive, (2) check it and rehearse a restore, (3) then ask to delete the D: copy (Q12).

### 6.7 Shrinking the WSL disk

Compact only when at least 50 GiB has been freed, and only with the human present:
1. All agents stopped, everything pushed, ledger published, no backup running, containers stopped, `sync`.
2. Update `C:\Users\fraza\wsl_compact\run_compact.ps1` and `diskpart_compact.txt`. **Both still point to the old C: location** [V].
3. Run it from Windows as administrator. It shuts WSL down and compacts. An earlier run took the file from 871 to 592 GB (yaarian-paused-for-wsl-move.md).
4. Leave out its last line, `--set-sparse true`, until someone confirms it is safe on this WSL version [?].
5. Afterwards run `git fsck` and check free space. An abrupt shutdown is what damaged git this week, so never automate this step.

---

