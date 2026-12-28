#!/usr/bin/env bash
# From projects/yaarian/services/backend: probe.sh <name of the probe file> [-t pattern]
export YAARIAN_TEST_DATABASE=yaarian_t052s5o_test
PROBE="$1"
export PROBE
shift
../../node_modules/.bin/vitest run --config ../../../../data/t052-s5-o/vitest.config.mjs --no-fsModuleCache "$@" 2>&1 | tee ../../../../data/t052-s5-o/probe-last.log | grep -E "Tests  |✓|×|✗|Error:|NOTE|APPLIED|does not fit" | cut -c1-600
cp ../../../../data/t052-s5-o/probe-last.log "../../../../data/t052-s5-o/probe-$PROBE.log"
