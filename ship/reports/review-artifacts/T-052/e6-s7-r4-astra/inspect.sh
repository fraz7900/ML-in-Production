cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b || exit 1
ls -l
cat /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/build.log /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/typecheck.log /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/baseline.log
for name in cases earlier current; do
  if test -f "$name.log"; then
    grep -E '✓|×|FAIL|Error|Duration|Test Files|Tests  ' "$name.log" | cut -c1-260
  fi
done
cat /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/marks.log
git status --short
node --check /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/faults.config.mjs
if test "$1" = source; then
 cat /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/faults.config.mjs /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/faults.sh
fi
date -u
lslocks --noheadings --output COMMAND,PID,PATH | grep 'yaarian-tests-b.lock'
if test -f /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/current.log; then
 grep -E '^AssertionError|^ FAIL |Duration|^      Tests' /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/current.log
fi
git status --short
git rev-parse HEAD
cat /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-b/result.json
