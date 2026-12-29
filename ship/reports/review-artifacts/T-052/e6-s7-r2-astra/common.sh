grep -q 'lint exit' data/t052-s7r2-a/static.log || exit 2
test "$(git rev-parse HEAD)" = d9279da8fa50a9095dad4c6a2c1f0435376695c2 || exit 3
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s7r2a_test
export NO_COLOR=1
cd projects/yaarian/services/backend || exit 4
review_test(){
  date -u
  ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --reporter=verbose "$@"
  echo "vitest exit $?"
  date -u
}
review_group(){
  export PLAN="$1"
  shift
  review_test --config ../../../../data/t052-s7r2-a/review.config.mjs "$@"
}
