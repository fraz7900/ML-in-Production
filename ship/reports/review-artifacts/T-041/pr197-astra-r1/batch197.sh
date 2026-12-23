set -eu
base="$PWD"
out="$base/data"
cd projects/yaarian
npm ci --ignore-scripts
npm run build:shared
vitest="$PWD/node_modules/.bin/vitest"
cd services/backend
"$vitest" run --maxWorkers=1 --no-file-parallelism src/talk-schema.test.ts src/call-refs-migration.test.ts src/migration-loader.test.ts > "$out/baseline197.log" 2>&1 || cat "$out/baseline197.log"
tail -12 "$out/baseline197.log"
cd "$out/astra197"
"$vitest" run --maxWorkers=1 --no-file-parallelism talk-schema-check.test.ts talk-schema-lock.test.ts talk-schema-mut.test.ts --reporter=default --reporter=json --outputFile.json="$out/details197.json" > "$out/probe197.log" 2>&1 || echo "Check expected negatives in probe197.log"
tail -14 "$out/probe197.log"
