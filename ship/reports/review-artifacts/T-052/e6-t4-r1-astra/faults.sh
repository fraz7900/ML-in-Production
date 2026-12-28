source data/t052-t4-a/env.sh
# Do not overlap the two-worker group run.
for n in {1..180}; do
  if grep -q 'Duration ' ../../../../data/t052-t4-a/groups.log; then break; fi
  sleep 5
done
grep -q 'Duration ' ../../../../data/t052-t4-a/groups.log
function runfault(){
  FAULT="$1" ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers=1 --reporter verbose --config ../../../../data/t052-t4-a/fault.config.mjs "${@:2}" || echo "Check test count and assertion for $1"
}
runfault reporter src/staff/asked-erased.test.ts -t 'erased: the reporter' > ../../../../data/t052-t4-a/reporter.log 2>&1
runfault mine src/staff/asked-erased.test.ts -t 'erased: the reported person' > ../../../../data/t052-t4-a/mine.log 2>&1
runfault date src/staff/asked-erased.test.ts -t 'asks before and after' > ../../../../data/t052-t4-a/date.log 2>&1
runfault incoming src/staff/asked-erased.test.ts -t 'block against' > ../../../../data/t052-t4-a/incoming.log 2>&1
runfault priority src/staff/asked-erased.test.ts -t 'keeps the first' > ../../../../data/t052-t4-a/priority.log 2>&1
runfault decline src/staff/asked-erased.test.ts -t 'logs' > ../../../../data/t052-t4-a/decline.log 2>&1
runfault line src/staff/asked-erased.test.ts -t 'says of the two' > ../../../../data/t052-t4-a/line.log 2>&1
runfault interest src/staff/asked-erased.test.ts -t 'interests' > ../../../../data/t052-t4-a/interest.log 2>&1
runfault cast src/staff/k3f-repro.test.ts src/staff/k3g-closings.test.ts src/staff/k3h-missing.test.ts -t '546:|551 ship-latest-end' > ../../../../data/t052-t4-a/cast.log 2>&1
TRUTH_ONLY=1 runfault cast src/staff/truth.test.ts -t 'shows a friendship' > ../../../../data/t052-t4-a/truth.log 2>&1
runfault order src/staff/asked-erased.test.ts -t '^(?!.*real terminal)' > ../../../../data/t052-t4-a/order.log 2>&1
PROBE=1 runfault order -t 'erasure and row removal both' > ../../../../data/t052-t4-a/order-probe.log 2>&1
runfault next src/staff/asked-erased.test.ts src/staff/k3e-repro.test.ts -t '^(?!.*real terminal)' > ../../../../data/t052-t4-a/next.log 2>&1
PROBE=1 runfault next -t 'm decline' > ../../../../data/t052-t4-a/next-probe.log 2>&1
