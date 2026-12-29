# from projects/yaarian/services/backend: which older tests hold the faults that S7 lets through
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-042-195-review-astra/data/t052-s7-o
for pair in 1,2 3,5 6,7 8,10 11,12 14,20 13,18 21; do
  echo "=== older tests, faults $pair"
  S7O_HOLD=1 LINES_MAX=40 bash "$S/run.sh" "h$pair" "$pair"
done
