#!/bin/bash
set -eu
cd projects/yaarian/services/backend
read_upper() { git show 30e92209deaf946618467f1f2de5459d41da76e3:projects/yaarian/services/backend/"$1"; }
erase_source() { read_upper "src/safety/erase/$1.ts"; }
for part in ended request-step line chat-step call-step consent-step; do erase_source "$part" | grep -nE '(<|>|limit|LIMIT|late|timestamp|BATCH|behind|ahead|budget|TIMEOUT)'; done
git diff 7f1b906194012d1873944ff05f37270638202ff1 30e92209deaf946618467f1f2de5459d41da76e3 -- src/safety/erase/report.test.ts
git rev-parse HEAD
cat /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s6b2-r3-astra/{run.sh,cleanup.mjs}
cat ../../package.json | head -50
