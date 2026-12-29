set -euo pipefail
test "$(git rev-parse HEAD)" = fc9b9c7d445d7008181e3271a36ba603330179a2
ln -s ../../projects/yaarian/node_modules data/t052-s6r3-a/node_modules
cp -R projects/yaarian/services/backend/migrations data/t052-s6r3-a/migrations
cd projects/yaarian/services/backend
flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/tsc -p tsconfig.build.json --outDir ../../../../data/t052-s6r3-a/dist
flock -w 7000 /tmp/yaarian-tests-b.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s6r3a_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config ../../../../data/t052-s6r3-a/probes.mjs --reporter=verbose --hideSkippedTests 2>&1 | tee ../../../../data/t052-s6r3-a/probes.log
