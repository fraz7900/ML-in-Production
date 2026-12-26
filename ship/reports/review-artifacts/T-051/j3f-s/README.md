# T-051 J3f S at b151fff2

Use the review head with shared built. From projects/yaarian/services/backend run `node --import tsx --input-type=module < /path/to/checks.mjs` for the three red assertions and the same command with locks.mjs for the scan matrix.

From the review worktree root run `python3 /path/to/mutations.py` with YAARIAN_TEST_DATABASE set to your own local test database and local Postgres and Redis running. Each of the three mutations must turn the cleaner tests red. The script fails if they survive and restores files after each. Use a clean worktree.

run.py is the original single run, including checkout, database creation and drop. The baseline and individual mutation logs came from that run. Vitest suppressed console output for passing files. proof.py reran just the survivors with file markers in loaded.log, with test database calls stubbed and startup database and Redis checks skipped for the app probe. The lock tests read real production files. The standalone mutations.py uses the same three scheduling faults and writes markers directly for reruns with the real services.
