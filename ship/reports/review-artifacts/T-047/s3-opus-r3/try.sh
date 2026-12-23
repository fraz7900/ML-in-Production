#!/usr/bin/env bash
# bash try.sh FILE TESTNAME "VAR=x VAR=y" ["..."]: one run per setting, one worker, one summary block each.
file=$1; name=$2; shift 2
for setting in "$@"; do
  echo "=== $file [$setting]"
  env $setting node_modules/.bin/vitest run --maxWorkers=1 "$file" -t "$name" 2>&1 \
    | grep -E "LIMITS|FREE|AssertionError|Error:|^ +Tests |Expected|Received|^    [-+] |✗|×" | sort -u | head -14
done
