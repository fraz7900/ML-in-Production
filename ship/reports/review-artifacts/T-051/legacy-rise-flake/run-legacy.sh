#!/bin/bash
# why "legacy rise authorizer reads both ... in one statement" saw two statements on GitHub (#220): four modes side by side
O=/home/fraz79/projects/paseo-trial-repo/data/orch-f8
export FORCE_COLOR=0 TMPDIR=$O/tmp
unset DATABASE_URL REDIS_URL
L=$O/logs-legacy
mkdir -p "$L"
cd "$O/fresh/projects/yaarian" || exit 1
run() {
  (MODE=$1 DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=$2 node_modules/.bin/vitest run --root services/backend --config "$O/legacy-probe.mjs" --no-fsModuleCache --maxWorkers 1 --no-file-parallelism src/consent-legacy-rise-stamps.test.ts -t "legacy rise authorizer reads both" 2>&1; echo "exit $?") | tee "$L/$1.log" >/dev/null
}
run plain yaarian_orch_a_test &
run forced yaarian_orch_b_test &
run forced-fix yaarian_orch_c_test &
run forced-fix-mutant yaarian_orch_d_test &
run plain-fix-mutant yaarian_orch_e_test &
wait
for f in "$L"/*.log; do echo "== $(basename "$f")"; grep -aE "PROBE|LOADED|AssertionError|Error:|Tests  |^exit" "$f" | sort -u | cut -c1-400; done
