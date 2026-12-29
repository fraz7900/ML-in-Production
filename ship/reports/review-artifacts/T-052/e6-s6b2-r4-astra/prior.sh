#!/bin/bash
set -eu
cd /home/fraz79/projects/paseo-trial-repo
sed -n '16,43p' docs/lessons.md
grep -A6 '^#.*D-606' ship/decisions.md
cd ship/reports/review-artifacts/T-052
cat e6-s6b2-r3-{astra,opus}/result.json
cat e6-s6b2-r3-astra/{bounds.ts,probes.mjs} e6-s6b2-r3-opus/cap.log
ls | grep s6b2
