# PR 42 round 2 Astra

Run from this review worktree with Node 24.21.0, the existing loopback stack, and a new absolute S under the worktree's data directory. Set R to this directory. Use the repository test database with isolated schemas and matching Redis prefixes. No stack changes are necessary.

```bash
export S="$PWD/data/r2astra"
export R=/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-019/1a-r2-astra
export TMPDIR="$S/tmp" NPM_CONFIG_CACHE="$S/cache" npm_config_cache="$S/cache" YAARIAN_DB_TESTS=1
mkdir -p "$TMPDIR" "$S/head"
git archive 4362354 projects/yaarian | tar -x -C "$S/head"
(cd "$S/head/projects/yaarian" && npm ci --ignore-scripts && npm run typecheck && npm run lint && npm run test:m1)
python3 "$R/review.py"
agent-scratch-clean "$S"
```

The runner records individual exit codes, including expected test failures. Use a fresh artifact directory with a copy of the runner and delta test alongside the original round-1 directories to avoid replacing these logs. Only the archived mut copy is mutated. Tests use the head workspace install and compiled shared package. The red copy is fdedeef, whose production tree equals d27f1c5. The pre copy uses the pre-010 schema at 8eaabaa with the head SQL supplied via MIGRATION as in the original Astra test.

The first run of the backend-only copies warned about a missing parent tsconfig. I supplied the head tsconfig to these copies and included it in the saved runner. The clean head suite had the full project throughout. I corrected a duplicated nonce in my own fixture and reran both delta tests, using the full head copy for head-delta.log. For just the gating case, copy delta.review.test.ts into services/backend/src in a scratch head and run ../../node_modules/.bin/vitest run src/delta.review.test.ts -t 401 from services/backend. It needs no DB. Six assertions fail.

For populated.log I copied the head backend.test.ts to src/populated.review.test.ts and inserted the two assertions shown in populated.diff. I ran that file with -t 'recreates an evicted' against LiveKit.

The original Astra and Opus cases are in head-original.log and red-original.log, with upgrade.log separate. The two extra mutation comparisons are mut-upgrade*.log and mut-fastTimeout*.log. Each original reviewer control fails on its respective mutation while the PR tests pass. For other mutations see the exact substitutions in review.py and their individual mut-*.log files.

The initial sandbox registry request returned EAI_AGAIN and GitHub was unreachable. Both network-enabled retries succeeded. The install reported 23 moderate advisories in the unchanged lockfile. gh pr checks 42 passed check (3.11) and check (3.12) in run 50510881672 and yaarian in run 50510881594. gh pr view 42 confirmed 4362354b861639377a704e609e6680f4524bb01d, 391 additions and 15 deletions.
