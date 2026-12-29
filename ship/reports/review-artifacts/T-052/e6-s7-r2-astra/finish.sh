flock -w 7000 /tmp/yaarian-tests-b.lock node data/t052-s7r2-a/drop.cjs > data/t052-s7r2-a/drop.log 2>&1 || exit 1
cat data/t052-s7r2-a/drop.log
git status --short
git rev-parse HEAD
