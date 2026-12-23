#!/bin/bash
set -u
export DEPLOY_ENV=test YAARIAN_DB_TESTS=1 NO_COLOR=1
d="$PWD/data/astra187"
log=$(mktemp -d "$d/run-XXXXXX")
echo "$log"
run() {
  local tag=$1
  shift
  timeout 240 "$@" >"$log/$tag.log" 2>&1
  local status=$?
  echo "$tag $status $(grep -E 'Tests +[0-9]|mutant ' "$log/$tag.log" | tail -2 | xargs)"
  echo "$tag $status" >> "$log/status"
}
cd "$d"
mkdir "$log/migrations"
(
 cd "$log"
 touch migrations/001_first.sql migrations/001_other.sql migrations/.hidden migrations/025_v2.sql
 ls -A migrations | grep -vE '^[0-9]{3}_[a-z_]+\.sql$'
 ls migrations | cut -c1-3 | uniq -d
 mkdir newline; cd newline; mkdir migrations
 touch $'migrations/001_first.sql\n002_second.sql' migrations/002_duplicate.sql
 ls -A migrations | grep -vE '^[0-9]{3}_[a-z_]+\.sql$'
 echo "newline grep=$?"
 ls migrations | cut -c1-3 | uniq -d
) | tee "$log/readme"
v="$d/node_modules/.bin/vitest"
run probe "$v" run --no-fsModuleCache --reporter verbose review.test.ts
cd "$d/../../projects/yaarian"
run typecheck npm run typecheck
run lint npm run lint
cd services/backend
for f in src/*migrat*.test.ts src/lock-sites*.test.ts src/{pr162-opus-2321-backfill-concurrent,room-generation,join-check,notice-schema,webhook-close-barrier}.test.ts; do
 run "${f##*/}" "$v" run --no-fsModuleCache "$f"
 if grep -qE 'EACCES|EPERM|ECONNREFUSED' "$log/${f##*/}.log"; then echo "service connection failed"; exit 2; fi
done
for variant in invalid dots duplicate touch gap reverse lock key skip record timeout partial catalog later group; do
 run "$variant" env VARIANT="$variant" "$v" run --no-fsModuleCache --config "$d/mutations.mjs" src/migration-loader.test.ts
done
