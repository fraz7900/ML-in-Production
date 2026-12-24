#!/bin/bash
# run.sh FILE NAME-PATTERN [ENV=VALUE ...]   one file, one worker, no cache on disk
dir=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/data/t047-s5-opus-r1/m/services/backend
file=$1; name=$2; shift 2
cd "$dir" || exit 1
echo "=== $file | $name | $*"
env "$@" timeout 240 /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/projects/yaarian/node_modules/.bin/vitest run "$file" -t "$name" \
  --fsModuleCache=false --cache=false --maxWorkers=1 --no-color 2>&1 \
  | grep -E "NOTE|✓|✗|×|Error:|Tests |Test Files|expected|received|^ *[-+] |Duration|too slow" | grep -v "^ *at " | cut -c1-230 | head -40
