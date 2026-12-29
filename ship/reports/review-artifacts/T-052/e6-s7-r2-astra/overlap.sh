source data/t052-s7r2-a/common.sh
flock -w 7000 /tmp/yaarian-tests-b.lock ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --reporter=verbose --config ../../../../data/t052-s7r2-a/overlap.config.mjs -t 'seed 1 ' > ../../../../data/t052-s7r2-a/overlap.log 2>&1
echo "vitest exit $?" >> ../../../../data/t052-s7r2-a/overlap.log
