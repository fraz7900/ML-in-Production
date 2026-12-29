#!/bin/bash
# After the repair: the same faults, then the two files with src/files/, typecheck and lint.
# Run from projects/yaarian/services/backend.
out=../../../../data/t056-a8-fix2
bash "$out/faults.sh" after
DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t056a8_test \
  flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src \
  src/files-off.test.ts src/files/ > "$out/green.log" 2>&1
echo "== green exit $?"
grep -E '^ +× |Test Files |^ +Tests ' "$out/green.log"
(cd ../.. && flock -w 7000 /tmp/yaarian-tests-b.lock npm run typecheck > ../../data/t056-a8-fix2/typecheck.log 2>&1; echo "typecheck exit $?")
(cd ../.. && flock -w 7000 /tmp/yaarian-tests-b.lock npm run lint > ../../data/t056-a8-fix2/lint.log 2>&1; echo "lint exit $?")
