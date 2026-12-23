# T-046 S1a, fix pass 1, on top of your S1b branch

You know this tool; no read-back. First finish S1b as briefed. Then the fixes as commits of their own on `agent/T-046-s1b-report` (they touch the same files), and make the real run and the user's first page AFTER them, so that the user reads a list made by the repaired rules.
Fresh Opus at 4702a3cc: FAIL, 2 MAJOR, 9 MINOR. In the main checkout: `data/reviews/t046-s1a-opus-r1.json`; tests in `ship/reports/review-artifacts/T-046/s1a-opus-r1/`. First commit the reproductions as failing tests. The reviewer found nothing that makes one of the 83 folders wrong today.

1. **101 (MAJOR):** any trace of an unfinished git operation in the folder's git entry gives a new code `in_progress`: `rebase-merge`, `rebase-apply`, `sequencer`, `MERGE_HEAD`, `MERGE_AUTOSTASH`, `CHERRY_PICK_HEAD`, `REVERT_HEAD`, `BISECT_LOG`. One test each.
2. **102 (MAJOR):** the cross-check of the whole group: everything that the walk finds and that `ls-files` does not name must lie at or below a path that `git status` named; otherwise a reason. A gitlink among the tracked names is `nested`.
3. **103, 108:** `--no-replace-objects` and the three settings in the git call; a configured `core.worktree`, `filter.*.clean` or `filter.*.process` stops the run (exit 3); in the sandbox also `--unshare-pid`, `--new-session`, and an empty `/tmp` where root, repository and state do not lie below it.
4. **104:** a pull request found only by its branch name counts as finished only if HEAD is its `headRefOid` or an ancestor of it.
5. **105:** a folder that holds `HEAD`, `objects` and `refs` side by side is `nested`.
6. **106:** a locked worktree is refused (`hold`), and an untracked or ignored file younger than 48 hours outside packages and tool caches gives `idle`. File dates stay no proof of quiet, only a sign of use.
7. **107:** a branch without a commit gives this one item `unpublished` and does not stop the list.
8. **109:** test 19 works with what is ALLOWED (imported modules, functions of `os`, the first words of each outside command) and fails for a file of an unknown kind in the tool's folder.
9. **110:** the 17 guards without a test get one, as far as each is a few lines; list those you leave out and why.
10. **111:** the output names every known limit in plain words, and unreadable processes of this user with their program's name.
11. The sentences for the design (`--dev /dev`, the new code, 104, 106, the format of `detail`): put them into your message; the designer changes the note.

Checks, pushing and commands as before. Push once when S1b and the fixes are green. Finish with the message that the S1b brief asks for (the first page of the list word for word), and what changed in the numbers through the repaired rules.
