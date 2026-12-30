#!/bin/bash
set -euo pipefail
test "$(git rev-parse HEAD)" = 2c7f455dbd81f9626e37da7f53f045a583edba70
git diff --exit-code HEAD
git diff --exit-code 71d9801f3 HEAD -- projects/yaarian/services/backend/src/staff/truth.test.ts projects/yaarian/services/backend/src/safety/erase/f7-story.test.ts
cd projects/yaarian/services/backend
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian DEPLOY_ENV=test YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t053oca2_test NO_COLOR=1
if [[ ${1:-} != locked ]]; then
  cd ../../../..
  exec flock -w 7000 /tmp/yaarian-tests-b.lock bash data/t053-oc-a2/run.sh locked
fi
cleanup_database() {
  node --input-type=module -e '
    import { Client } from "pg";
    const db = new Client({connectionString:"postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/postgres"});
    await db.connect();
    try {
      await db.query("DROP DATABASE IF EXISTS yaarian_t053oca2_test");
      if ((await db.query("SELECT 1 FROM pg_database WHERE datname=$1",["yaarian_t053oca2_test"])).rowCount) throw Error("still present");
      console.log("Verified yaarian_t053oca2_test absent");
    } finally { await db.end() }
  ' 2>&1 | tee ../../../../data/t053-oc-a2/drop.log
}
trap cleanup_database EXIT
run_files() {
  ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src "$@"
}
probe_bio() {
  export BACK_MS="$1" SECOND="$2" FAULT="$3"
  echo "back_ms=$1 second=$2 fault=$3"
  local code=0
  run_files --config ../../../../data/t053-oc-a2/probe.config.mjs src/bio-opener.test.ts || code=$?
  echo "exit=$code"
  if [[ "$3" = none ]]; then test "$code" = 0; else test "$code" = 1; fi
}
run_files src/bio-opener.test.ts src/staff/truth.test.ts src/safety/erase/f7-story.test.ts 2>&1 | tee ../../../../data/t053-oc-a2/plain.log
{
  probe_bio 0 lower none
  probe_bio 0 higher none
  probe_bio 1000 lower none
  probe_bio 5000 higher none
  probe_bio 0 lower follow
  probe_bio 5000 higher swap
} 2>&1 | tee ../../../../data/t053-oc-a2/probes.log
