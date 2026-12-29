# from projects/yaarian/services/backend, after batch2: (a) my gap cases against the faults, (b) the older tests against the
# faults that S7 lets through, (c) other seeds with the product unchanged.
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-042-195-review-astra/data/t052-s7-o
for pair in 1,18 2,3 6,5 10,21 20,4; do
  echo "=== gap cases, faults $pair"
  bash "$S/gaps.sh" "g$pair" "$pair"
done
for pair in 1,2 3,5 6,7 8,10 11,12 14,20 21; do
  echo "=== older tests, faults $pair"
  S7O_HOLD=1 LINES_MAX=30 bash "$S/run.sh" "h$pair" "$pair"
done
echo "=== seeds 2-4 and 5-7, no fault"
S7O_SEEDS="2-4,5-7" bash "$S/run.sh" "seeds2-7" "0,00" src/safety/erase/s7-model.test.ts
