# from projects/yaarian/services/backend: the model's seed 1 against my faults, two side by side in each run
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-042-195-review-astra/data/t052-s7-o
M=src/safety/erase/s7-model.test.ts
for pair in 3,4 5,6 7,8 9,10 11,12 13,16 17,18 19,20; do
  echo "=== faults $pair"
  bash "$S/run.sh" "m$pair" "$pair" "$M" -t "seed 1 "
done
