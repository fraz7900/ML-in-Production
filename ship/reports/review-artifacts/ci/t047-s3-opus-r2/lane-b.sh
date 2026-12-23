#!/bin/bash
# join-removal before and after with a look 700 ms late; then the start that never waits (no barrier).
base=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/data/t047-s3-opus-r2
python3 -I "$base/prev.py"
bash "$base/go.sh" head "uncertain listing" src/d-late-e976f289.test.ts
bash "$base/go.sh" head "uncertain listing" src/d-late-3dd5dbea.test.ts
bash "$base/go.sh" nobarrier successive src/pr139-r2-repro.test.ts
bash "$base/go.sh" nobarrier "1401" src/pr139-r3-repro.test.ts
