#!/bin/bash
# From the worktree root. Unchanged files first, then the faults, each run behind the lock.
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052sqo_test
cd projects/yaarian/services/backend || exit 1
v() { flock -w 1500 /tmp/yaarian-tests-a.lock ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 "$@"; }
f() { v --config ../../../../data/t052-sq-o/faults.mjs --mode "$1" src/staff/rest.test.ts -t "800|gathered list"; }
c() { v --config ../../../../data/t052-sq-o/faults.mjs --mode "$1" src/staff/codes.test.ts -t "returns unsure with no code"; }
v src/staff/rest.test.ts src/staff/codes.test.ts > ../../../../data/t052-sq-o/a1-two.log 2>&1; echo "two files $?"
f clean > ../../../../data/t052-sq-o/r01-clean.log 2>&1; echo "clean $?"
f clean+old > ../../../../data/t052-sq-o/r02-clean-old.log 2>&1; echo "clean+old $?"
f astra > ../../../../data/t052-sq-o/r03-astra.log 2>&1; echo "astra $?"
f plain > ../../../../data/t052-sq-o/r04-plain.log 2>&1; echo "plain $?"
f filter > ../../../../data/t052-sq-o/r05-filter.log 2>&1; echo "filter $?"
f slice > ../../../../data/t052-sq-o/r06-slice.log 2>&1; echo "slice $?"
f each > ../../../../data/t052-sq-o/r07-each.log 2>&1; echo "each $?"
f group > ../../../../data/t052-sq-o/r08-group.log 2>&1; echo "group $?"
f blocked > ../../../../data/t052-sq-o/r09-blocked.log 2>&1; echo "blocked $?"
f array > ../../../../data/t052-sq-o/r10-array.log 2>&1; echo "array $?"
f cheap > ../../../../data/t052-sq-o/r11-cheap.log 2>&1; echo "cheap $?"
f astra+old > ../../../../data/t052-sq-o/r12-astra-old.log 2>&1; echo "astra+old $?"
f nohash > ../../../../data/t052-sq-o/p1-nohash.log 2>&1; echo "nohash $?"
f nomerge > ../../../../data/t052-sq-o/p2-nomerge.log 2>&1; echo "nomerge $?"
f noloop > ../../../../data/t052-sq-o/p3-noloop.log 2>&1; echo "noloop $?"
f noindex > ../../../../data/t052-sq-o/p4-noindex.log 2>&1; echo "noindex $?"
f ssd > ../../../../data/t052-sq-o/p5-ssd.log 2>&1; echo "ssd $?"
f smallmem > ../../../../data/t052-sq-o/p6-smallmem.log 2>&1; echo "smallmem $?"
f nomaterial > ../../../../data/t052-sq-o/p7-nomaterial.log 2>&1; echo "nomaterial $?"
f noanalyze > ../../../../data/t052-sq-o/p8-noanalyze.log 2>&1; echo "noanalyze $?"
c clean > ../../../../data/t052-sq-o/c1-clean.log 2>&1; echo "codes clean $?"
c clean+old > ../../../../data/t052-sq-o/c2-old.log 2>&1; echo "codes old $?"
c tellsCode > ../../../../data/t052-sq-o/c3-tellscode.log 2>&1; echo "codes tellsCode $?"
c saysBusy > ../../../../data/t052-sq-o/c4-saysbusy.log 2>&1; echo "codes saysBusy $?"
v src/staff > ../../../../data/t052-sq-o/a2-staff.log 2>&1; echo "src/staff $?"
