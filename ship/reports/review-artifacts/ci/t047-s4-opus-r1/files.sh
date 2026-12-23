#!/bin/bash
# files.sh BUSY FILE...   whole files of the clean copy one after another, one worker; BUSY busy processes for 50 s
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t047-s4-opus-r1/head/services/backend || exit 1
busy="$1"; shift
for ((i = 0; i < busy; i++)); do timeout 50 node -e "for(;;);" & done
for file in "$@"; do
  echo "== $file (busy $busy) $(cut -d' ' -f1 /proc/loadavg)"
  node ../../node_modules/vitest/vitest.mjs run "$file" --reporter=verbose 2>&1 \
    | grep -E "^ +(×|→)|Tests  |Duration|Unhandled" | cut -c1-200
done
cut -d' ' -f1-3 /proc/loadavg
wait
