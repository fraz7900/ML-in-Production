#!/bin/bash
# run.sh LABEL FILTER [FAULT] [NAME]: one test file, one worker, own config; the log goes to logs/LABEL.log.
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian || exit 1
export VITE_CONFIG_NATIVE_IGNORE_WARNING=true
if [ -n "$3" ]; then export FAULT="$3"; fi
node_modules/.bin/vitest run --config ../../data/t041-s6b2-opus-r1/vitest.config.ts --maxWorkers=1 --fsModuleCache=false \
  --reporter=default --disableConsoleIntercept -t "${4:-}" "$2" > "../../data/t041-s6b2-opus-r1/logs/$1.log" 2>&1
echo "$1 exit $?"
