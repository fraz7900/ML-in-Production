#!/bin/bash
# Round-2 1141: both faults of F-T-047-161 and late looks on correct code; join-removal in the second lane.
base=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/data/t047-s3-opus-r2
r2=src/pr139-r2-repro.test.ts
join=src/join-removal.test.ts
lane1() {
  bash "$base/go.sh" head successive "$r2"
  bash "$base/go.sh" nowait successive "$r2"
  bash "$base/go.sh" perwait successive "$r2"
  LATE_LOOK=1800 bash "$base/go.sh" perwait successive "$r2"
  LATE_REPLY=1800 bash "$base/go.sh" perwait successive "$r2"
  LATE_LOOK=1800 bash "$base/go.sh" head successive "$r2"
  LATE_REPLY=1800 bash "$base/go.sh" head successive "$r2"
  LATE_LOOK=0,2000 bash "$base/go.sh" head successive "$r2"
  LATE_LOOK=4000 bash "$base/go.sh" head successive "$r2"
}
lane2() {
  bash "$base/go.sh" head "uncertain listing" "$join"
  bash "$base/go.sh" joinperwait "uncertain listing" "$join"
  JOIN_LATE=300 bash "$base/go.sh" joinperwait "uncertain listing" "$join"
  JOIN_LATE=300 bash "$base/go.sh" head "uncertain listing" "$join"
  JOIN_LATE=700 bash "$base/go.sh" head "uncertain listing" "$join"
  bash "$base/go.sh" head "uncertain listing" src/d-hang.test.ts
  bash "$base/go.sh" doubled 1421 src/pr139-r3-repro.test.ts
  bash "$base/go.sh" head 1421 src/pr139-r3-repro.test.ts
}
lane1 > "$base/batch1-lane1.txt" 2>&1 &
lane2 > "$base/batch1-lane2.txt" 2>&1 &
wait
