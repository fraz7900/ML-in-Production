#!/usr/bin/env bash
# The second round of probes, one after the other; then the author's route tests three at a time, twice (a busy computer).
cd "$(dirname "$0")/../../projects/yaarian" || exit 1
CONFIG=../../data/t041-s6a1c-opus-r1/vitest.config.mjs
probe() { PROBE="$1" timeout 200 node_modules/.bin/vitest run --config "$CONFIG" --fsModuleCache=false 2>&1 | grep -E "PROBE|^ +(×|Tests)|AssertionError" | cut -c1-900; }
echo "== scan"; probe scan.probe.test.ts | grep -E "first commit|Tests|×"
echo "== event"; probe event.probe.test.ts | grep -E "nopool|Tests|×|Assert"
echo "== rest"; probe rest.probe.test.ts
echo "== gaps, real code"; probe gaps.probe.test.ts
echo "== gaps, places-per-asked"; FAULT=places-per-asked probe gaps.probe.test.ts
echo "== gaps, time-from-the-place"; FAULT=time-from-the-place probe gaps.probe.test.ts
suite() { timeout 300 node_modules/.bin/vitest run --config "$CONFIG" src/talk/routes.test.ts 2>&1 | grep -E "^ +(×|Tests)|AssertionError|Error:" | cut -c1-200; }
for round in 1 2; do
  echo "== the author's tests, three at once, round $round, load $(cut -d' ' -f1 /proc/loadavg) of $(nproc)"
  suite & suite & suite &
  wait
done
echo "== the two neighbours, ten times"
for round in 1 2 3 4 5 6 7 8 9 10; do
  timeout 100 node_modules/.bin/vitest run --config "$CONFIG" src/talk/routes.test.ts -t "twenty times|before the commit" 2>&1 | grep -E "^ +(×|Tests)" | cut -c1-160
done
