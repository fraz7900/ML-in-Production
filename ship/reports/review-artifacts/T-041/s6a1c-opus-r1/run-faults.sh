#!/usr/bin/env bash
# Each deliberate fault against the author's route tests, one after the other. Usage: run-faults.sh NAME...
cd "$(dirname "$0")/../../projects/yaarian" || exit 1
for fault in "$@"; do
  echo "== $fault"
  FAULT="$fault" timeout 200 node_modules/.bin/vitest run --config ../../data/t041-s6a1c-opus-r1/vitest.config.mjs \
    --fsModuleCache=false src/talk/routes.test.ts 2>&1 | grep -E "^ +(×|Tests)|AssertionError|fault does not fit|Error:" | cut -c1-210
done
