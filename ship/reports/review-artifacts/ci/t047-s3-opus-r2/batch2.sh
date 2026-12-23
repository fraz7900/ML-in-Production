#!/bin/bash
# Round-3 1141 as it is and with both waits required (d-two); the hang without a barrier in the second lane.
base=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/data/t047-s3-opus-r2
r3=src/pr139-r3-repro.test.ts
two=src/d-two.test.ts
lane1() {
  bash "$base/go.sh" nostmt "three consent" "$r3"
  LATE_LOOK=1800 bash "$base/go.sh" nostmt "three consent" "$r3"
  LATE_LOOK=1800 bash "$base/go.sh" head "three consent" "$r3"
  bash "$base/go.sh" head "three consent" "$two"
  LATE_LOOK=1800 bash "$base/go.sh" head "three consent" "$two"
  bash "$base/go.sh" nostmt "three consent" "$two"
  LATE_LOOK=1800 bash "$base/go.sh" nostmt "three consent" "$two"
}
lane2() {
  bash "$base/go.sh" nobarrier successive src/pr139-r2-repro.test.ts
  bash "$base/go.sh" nobarrier "three consent|1401" "$r3"
}
lane1 > "$base/batch2-lane1.txt" 2>&1 &
lane2 > "$base/batch2-lane2.txt" 2>&1 &
wait
