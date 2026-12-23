#!/bin/bash
# go.sh COPY NAME-FILTER FILE...   runs the named tests of one scratch copy, one worker, short output
base=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/data/t047-s3-opus-r1
copy="$1"; filter="$2"; shift 2
cd "$base/$copy/services/backend" || exit 1
echo "== $copy [$filter] $*"
node ../../node_modules/vitest/vitest.mjs run "$@" -t "$filter" --reporter=verbose 2>&1 \
  | grep -E "^ +(✓|×|→)|^[-+] +\"|Duration|Unhandled|No test" \
  | sed -E 's/ > (PR #139|join (removal|check))[^>]*>/ >/' | cut -c1-230
