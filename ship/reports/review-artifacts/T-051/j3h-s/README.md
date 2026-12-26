# T-051 J3h S at 7fae2485

Run from this detached worktree root, after building shared. No tracked files are edited.

- `node data/j3h-S/scan.mjs` compares the production inventory at head, then appends one query in memory to the indicated file. The three columns per file count table-specific violations at 27c2e354, e25fc882 and 7fae2485 in order. See scan.log. The older scanner lacks the new account_erasures rule.
- `python3 data/j3h-S/run.py` runs the 21 touched files with one worker, verifies the quoted-marker examples on PostgreSQL temporary tables, then runs one in-memory fault per fresh Vitest invocation. See postgres.log and the log named after each fault. Each run records the loaded module in loaded.log. Child edits have a second child mark. Files are transformed by config.mjs with fsModuleCache off. Local Redis and PostgreSQL required. Uses and drops only yaarian_j3hs_test.
- After run.py finishes, `python3 -B data/j3h-S/timing.py` tests one slower schedule with the unmodified server and then the same schedule with a longer signal deadline as a control. The proxy forwards the first maintenance query it sees after the normal setup delay, then stops forwarding before its reply. This models a busy run in which the setup straddles a scheduled sweep. The final case throws after WebSocket open. Same database and cleanup.

The writeFail case intentionally simulates failure before the preload file exists. Inspect the empty yaarian-j3h-* directory under this scratch folder and writeFail.log. The directory is left as evidence per the review brief.
