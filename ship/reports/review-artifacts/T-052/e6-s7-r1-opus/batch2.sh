# from projects/yaarian/services/backend: (a) the two worlds against the faults that the model let through, two side by side;
# (b) my gap cases with the same faults: each must turn its own case red, which shows that the state is what is missing.
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-042-195-review-astra/data/t052-s7-o
W=src/safety/erase/s7-worlds.test.ts
for pair in $1; do
  echo "=== worlds, faults $pair"
  bash "$S/run.sh" "w$pair" "$pair" "$W"
done
