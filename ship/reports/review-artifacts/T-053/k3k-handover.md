# K3k handover (2026-12-26 10:40): the first builder's seat ran out, you finish the slice

The brief stays `k3k-brief.md` beside this file; read it first, with `k3h-brief.md` for rules, checks and commands. Branch `agent/T-053-k3k-second-repair`, folder `t-039-202-review-astra`, head `de114ca2b` (pushed). The orchestrator has read all three commits (`1fb87856` red tests, `5b5d5927`, `de114ca2`): right. **Product code is finished** except row 712/465, which still waits for the user: do not build it.

**What lies uncommitted in the folder** (written by the first builder, copies in the main checkout under `data/k3k-unfinished/`): `k3k-repro.test.ts`, `k3k-terminal.test.ts`, `k3k-resume.test.ts` (new). Also `data/k3k-faults.mjs`, `data/k3k-drop-db.mjs`, `data/pr-t053-k3k-body.md` (ignored by git).

**Your work, in this order:**
1. Read the uncommitted tests. Run the three files, typecheck and lint. Green: commit them as commit 4 and push, before anything else.
2. `data/k3k-faults.mjs` names a file that does not exist yet: `data/k3k-child-fault.mjs`, a loader that plants a fault in the program started inside the terminal test (faults `main-*`, `711-no-last-check`, `692-shows-after-commit`). Write it. It must also leave a mark that it was loaded.
3. In the first run, 48 faults were loaded, 39 turned a test red, and these nine stayed green: `barred-between-unsaid`, `closed-handle-raw`, `closed-no-age`, `empty-offers-deleted`, `interrupted-state-unsaid`, `preserved-closed-not-compared`, `sticky-not-set-by-lift`, `sticky-only-for-done`, `sticky-stays-on-report`. For each: a test that notices it, or the reason why nobody can see a difference. Look first whether the fault was run against the right test (the table `focus`). The first builder may have repaired some after that run.
4. The whole table once more, one fault at a time, on `yaarian_k3k_b_test`; then all of `src/staff` with `src/lock-sites` on `yaarian_k3k_test`; typecheck; lint. Commit and push.
5. Bring `data/pr-t053-k3k-body.md` up to date ("not verified" first, the fault table with test names). Drop both test databases by their full names. Report.

If a test shows that product code is wrong, stop and tell me before you change it. Older tests are not changed without my yes. No deletes, no `rm`, no `git checkout` of files, no variable in a redirect, no heredoc; a dcg block: stop, report the code and the command. Put several checks into one script and say in each request what it touches.
