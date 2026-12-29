#!/bin/bash
set -e
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus
git status --short
git switch --detach 87863a8449e4d0b6095a4a6455e3e1e8fcc6475a
git rev-parse HEAD
cmp PROJECT.md /home/fraz79/projects/paseo-trial-repo/PROJECT.md
cat /home/fraz79/projects/paseo-trial-repo/docs/project-map.md /home/fraz79/projects/paseo-trial-repo/docs/review-protocol.md > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/rules
grep -n '^#' /home/fraz79/projects/paseo-trial-repo/docs/lessons.md | tail -30
cat /home/fraz79/projects/paseo-trial-repo/data/s7-fix2-brief.md
ls -l /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-astra/ /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-opus/ /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-fix2-build/
grep -n '^#' /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-design.md
git diff d9279da8f 87863a844 > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/delta
git diff --stat d9279da8f 87863a844
git log --oneline 30e92209deaf946618467f1f2de5459d41da76e3..HEAD
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend
find src -iname '*s7*' -o -iname '*eras*'
cat vitest.config.ts
node --version
