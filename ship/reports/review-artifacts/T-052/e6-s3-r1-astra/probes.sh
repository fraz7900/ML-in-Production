set -u
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s3a_test NODE_ENV=test
projects/yaarian/node_modules/.bin/tsx data/t052-s3-a/probe.mts > data/t052-s3-a/probe.log 2>&1
echo probe $?
projects/yaarian/node_modules/.bin/tsx data/t052-s3-a/order.mts > data/t052-s3-a/order.log 2>&1
echo order $?
projects/yaarian/node_modules/.bin/tsx data/t052-s3-a/plans.mts > data/t052-s3-a/plans.log 2>&1
echo plans $?
