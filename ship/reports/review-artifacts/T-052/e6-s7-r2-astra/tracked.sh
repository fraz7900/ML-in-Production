cd projects/yaarian || exit 1
git ls-files -z -- '*.ts' '*.tsx' '*.mjs' '*.js' '*.cjs' '*.mts' '*.cts' | flock -w 7000 /tmp/yaarian-tests-b.lock xargs -0 node_modules/.bin/eslint --no-warn-ignored > ../../data/t052-s7r2-a/tracked.log 2>&1
echo "tracked lint exit $?" >> ../../data/t052-s7r2-a/tracked.log
