# PR 23 D-037 delta at 7356d07

Use Node 24 and the running local stack from a review worktree. Set A to a fresh copy of this artifact directory so reruns preserve these logs. Run the following in Bash. Each db-run invocation creates its own randomly named database, changes only the scratch test-db.ts database name and drops the database on exit. The existing harness supplies unique Redis prefixes.

```bash
set -eo pipefail
S=$PWD/data/d037-verify-$$
mkdir -p "$S/tmp" "$S/head"
export TMPDIR=$S/tmp npm_config_cache=$S/cache YAARIAN_DB_TESTS=1
git archive 7356d07 | tar -x -C "$S/head"
(
  cd "$S/head/projects/yaarian"
  npm ci --ignore-scripts
  npm run typecheck
  npm run lint
  bash "$A/db-run.sh" npm run test:m1
  bash "$A/db-run.sh" bash "$A/focus.sh" "$A"
  bash "$A/db-run.sh" bash "$A/fresh.sh" "$A"
)
gh pr checks 23
agent-scratch-clean "$S"
```

- ci.log records sandbox DNS failure. ci-retry.log records the successful locked install. status.log lists individual exit codes. See m1.log, probes.log and fresh.log for matching CREATE and DROP entries.
- focused.log covers all seven relevant tests. The first mutation batch used Vitest defaults and M3.log lacked a transform marker. Disregard that batch for mutation evidence. Both scripts now disable the filesystem transform cache. control-fresh.log passes. M2-fresh.log and M3-fresh.log each identify the exact in-memory change and fail at the opened count, 1 instead of 0. No production source files are written.
- trace.py instruments a separate copy of the two test files. It verifies live health, kill success, the exit signal, failed health, release state before cleanup and the forwarded room. It uses a finite five-second pause in place of the indefinite pause. expiry also expires the child sender session and pauses reads before stopping the still-healthy process. trace and expiry pass. late forwards after cleanup and fails with one orphan. skipSQL omits release in both tests. The sending case fails as expected, but the held case passes because cleanRoom sees the nonce. See trace.log, expiry.log, late.log and skipSQL.log.
- startup.py simulates a split stdout message by writing the same LISTENING line in two fragments 200 ms apart and shortens the handshake timeout to 2.5 seconds. The test expects failed startup to have reaped the child. It fails, then the reviewer fixture kills and reaps the child in finally (startup-fresh.log).
- Checks are limited to the requested delta. CI results and PR head are in checks.log and pr.log. No local repo-wide Python gate was run.
