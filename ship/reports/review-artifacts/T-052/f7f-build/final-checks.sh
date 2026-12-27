#!/usr/bin/env bash
set -euo pipefail
bash data/f7f/check.sh test src/safety/erase/f7-clock.test.ts > data/f7f/final-clock.log 2>&1
cp data/f7f/lost.raw.log data/f7f/before-final-lost.raw.log
cp data/f7f/lost.raw.loaded data/f7f/before-final-lost.raw.loaded
node data/f7f/replay.mjs lost.raw > data/f7f/final-lost.raw-result.log 2>&1
rg -q 'lost.raw exit=1 Tests +1 failed' data/f7f/final-lost.raw-result.log
rg -q 'expected \[ 204' data/f7f/lost.raw.log
node data/f7f/busy.mjs > data/f7f/busy.log 2>&1
