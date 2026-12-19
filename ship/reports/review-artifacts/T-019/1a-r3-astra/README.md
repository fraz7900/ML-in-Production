# T-019 slice 1a, PR 42, D-046 (a)

Run from the review worktree with Node 24, a fresh ignored scratch directory, and the existing loopback test stack. Set R to the absolute path of this artifact directory beside the two round-two directories. The tests use their own schemas. Leave the shared services running.

```bash
export S="$PWD/data/r3astra"
export TMPDIR="$S/tmp" NPM_CONFIG_CACHE="$S/head/cache" npm_config_cache="$S/head/cache" YAARIAN_DB_TESTS=1 NO_COLOR=1
mkdir -p "$TMPDIR" "$S/head"
git archive 7079e58 projects/yaarian | tar -x -C "$S/head"
(cd "$S/head/projects/yaarian" && npm ci --ignore-scripts && npm run typecheck && npm run lint && npm run test:m1)
gh pr checks 42
python3 "$R/review.py"
python3 "$R/verify.py"
agent-scratch-clean "$S"
```

The first sandbox install failed with EAI_AGAIN. The network-enabled retry used the clean head archive above. GitHub and loopback also required network access. checks.log contains selected output and CI run IDs. results.log contains selected Vitest lines and individual exit codes from review.py. Expected failures are reported individually. The red tree is 50c053e, with only media.test.ts changed since 4362354. The original test runs select 401 only.

For 601 compare accepted-base and accepted-head. The same migration addition clears accepted_at on a seeded accepted call. For 602 compare release-head and release-control. The latter uses the saved Opus case on the same mutant. Neither change is in the real SQL. verify.py then changes only the scratch test projections. verify.log shows the resulting failures and both clean controls. No tracked files are modified.
