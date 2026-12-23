#!/bin/bash
# Round-3 1141 with its old fault and late looks, as it is (r3) and with both waits required (d-two).
base=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/data/t047-s3-opus-r2
r3=src/pr139-r3-repro.test.ts
two=src/d-two.test.ts
bash "$base/go.sh" nostmt "three consent" "$r3"
LATE_LOOK=1800 bash "$base/go.sh" nostmt "three consent" "$r3"
bash "$base/go.sh" nostmt "three consent" "$two"
LATE_LOOK=1800 bash "$base/go.sh" nostmt "three consent" "$two"
bash "$base/go.sh" head "three consent" "$two"
LATE_LOOK=1800 bash "$base/go.sh" head "three consent" "$two"
