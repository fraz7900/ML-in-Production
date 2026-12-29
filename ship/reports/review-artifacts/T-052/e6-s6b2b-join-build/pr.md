## Join the file store's settings into the erasing switch (T-052 S6b2b, T-056 A5)

A merge only, no new behaviour. It settles the four conflicts now, so `ERASING=all` can be merged last.

Both sides hold:
- The `FILES` settings, checks, table rows and codes `files_limit_setting_required` and `files_not_built` are as A5 has them.
- `erasing_all_not_built` and its refusal are gone, and the `ERASING` table row is S6b2b's.

Head `3674449a0e32747914c418ca357ed958632c32a8` (parents `30e92209d`, `7cf228585`).

Checks:
- Shared build and typecheck: pass.
- Lint: the plain run fails with 9 errors, all in ignored scratch under `apps/mobile/data/` in this worktree. It passes with that folder ignored.
- Named backend tests: 54 files passed, 1 skipped; 966 tests passed, 7 skipped. The full suite was not run.
- `git merge-tree` against the simulated `main` `20e3dcf6c`: no conflict.

No package, contract or test change beyond what the two sides bring.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
