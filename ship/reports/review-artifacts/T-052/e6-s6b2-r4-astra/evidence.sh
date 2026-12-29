#!/bin/bash
set -eu
cd projects/yaarian/services/backend
read_upper() { git show 30e92209deaf946618467f1f2de5459d41da76e3:projects/yaarian/services/backend/"$1"; }
erase_source() { read_upper "src/safety/erase/$1.ts"; }
erase_source report | sed -n '50,102p;158,191p'
erase_source report.test | grep -nE 'request|60 hours|late=|clock_behind|go-on'
read_upper src/db.ts | grep -A10 'function one'
git rev-parse HEAD
cd /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052
grep -inE '1924|2071|2042|turn|minute|step 3' e6-s6b2{a-fix1,-narrow,-next}-brief.md
grep -nE '601|clock|early|12h restore|gap|slowObserver' e6-s6b2-r3-astra/probes.log | head -45
