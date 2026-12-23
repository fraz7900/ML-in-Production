# Sentences from the third design review of T-046 (fresh Opus cf19c016, at cf92253c)

## S2a and T12 (closes F-T-046-51)
For each item `pack` first lists all names, applies the rules of section 3 to that list and compares the folder hashes with `list_run`. It then opens only names from that list, never one found later. At any refusal it kills rclone before closing its input, because a closed input counts as a finished upload. T12 also: a protected file that appears after the listing is not in what the stand-in received.

## S1a
1. "A pull request is this worktree's own if its branch is the one checked out, or its `headRefOid` equals HEAD. `not_finished` looks only at own pull requests; the task number counts only for `open_pr`."
2. "Every entry on disk that `git ls-files` does not name is untracked or ignored; `classify` walks the folder itself. An ignored path is known if any part of it is on the list; otherwise `unknown_ignored`."
3. "`classify` collects all reasons, not only the first. The class is `never` if `protected` is among them."
4. "`paths.json` has `format, root, repo, origin, keep, keep_prefixes, remote, drive_folder_id, package_names, protected_names, ignored_names`. `drive_folder_id` may be null until S5. `keep` holds the ten names of D-321, `keep_prefixes` holds `t-022`."
5. "S1a writes `D/class/<run>.json`."
6. "`collect` and `classify` may read the real folders from a checkout before S5, because they only read. Every program that calls rclone may not."
7. "`unreadable` counts processes of other users and is shown in the report; it does not make the facts partial. An unreadable process of uid 1000 is listed by name."
8. "A container or process path counts if it is the item, below it or above it. Only paths that touch the root are written to the facts."
9. "No containers is a complete answer, and `inspect` is not called. If a container vanishes between the two calls, both are repeated once, then the facts are partial."
10. "Expected exit codes: `symbolic-ref -q` 0 or 1, everything else 0. GitHub heads that are not in the local copy are left out of `rev-list`. If `main` is one of them, the facts are partial."
11. "48 hours and 7 days count from `google_date`. If the local clock differs by more than 5 minutes, the facts are partial. The 30 minutes count from the end of `collect` to the start of `classify`. An item without `logs/HEAD` is `idle`."
12. "A missing or old `hold.txt` gives a warning in the list and changes no class."
13. "Test 19 reads all files of the program, not those under `tests/`. Wrong arguments end with exit code 64."
14. "Also protected: `*api*key* *_key.* *-key.* *keys.* session.json login.json *.jwt`. A folder `_cacache` counts as `packages`."

## S1b
1. "S1b reads `D/class/<run>.json` and writes the complete `D/list/<run>.json` and `.txt`. It changes no file."
2. "`data` covers every untracked or ignored folder named `data` at any depth. `name` is the path from the item, and archives (`*.zip *.tar* *.tgz *.bundle *.sqlite`) are marked."
3. "`folders` has one entry for each direct subfolder, and one named `.` for the files directly in the item. The hash is SHA-256 over one JSON line per entry, sorted by the bytes of the path."
4. "Package folders are only measured with `lstat`; no name from them appears in the list."
5. "`detail` and `data` hold at most 50 names each, plus the number left out. The `.txt` says so."
