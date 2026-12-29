#!/bin/bash
set -eu
cd /home/fraz79/projects/paseo-trial-repo
cmp PROJECT.md "$OLDPWD/PROJECT.md" || cat PROJECT.md
cat docs/project-map.md docs/review-protocol.md
grep -n '^## ' docs/lessons.md
cat data/s6b2-last-text-brief.md
cd ship/reports/review-artifacts/T-052
du -ah e6-s6b2-r3-{astra,opus} | tail -100
