#!/bin/bash
set -eu
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus
git status --short
git switch --detach 87863a8449e4d0b6095a4a6455e3e1e8fcc6475a
git rev-parse HEAD
cmp /home/fraz79/projects/paseo-trial-repo/PROJECT.md /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/PROJECT.md || cat /home/fraz79/projects/paseo-trial-repo/PROJECT.md
cat /home/fraz79/projects/paseo-trial-repo/docs/project-map.md /home/fraz79/projects/paseo-trial-repo/docs/review-protocol.md
awk '/^## (Part )?D/{p=1} /^## (Part )?E/{p=0} p' /home/fraz79/projects/paseo-trial-repo/docs/lessons.md
grep '^## ' /home/fraz79/projects/paseo-trial-repo/docs/lessons.md
cat /home/fraz79/projects/paseo-trial-repo/data/s7-fix2-brief.md
grep '^##' /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-design.md
ls -l /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-astra /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-opus /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-fix2-build
git diff --stat d9279da8f 87863a844
git diff --stat 30e92209deaf946618467f1f2de5459d41da76e3 HEAD
find /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend/src -iname '*eras*' -o -iname '*s7*'
