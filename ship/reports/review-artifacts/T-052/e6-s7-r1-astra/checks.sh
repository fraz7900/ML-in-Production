set -u
cd projects/yaarian
git ls-files -z -- '*.ts' '*.tsx' '*.js' '*.mjs' '*.cjs' | xargs -0 node_modules/.bin/eslint --no-warn-ignored
echo "tracked lint exit $?"
cd services/backend
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_TEST_DATABASE=yaarian_t052s7a_test
run_review_tests() {
  ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src "$@"
}
set +e
run_review_tests src/safety/erase/s7- src/email-confirmed-at.test.ts src/lock-sites src/safety/erase/{map,ended,chat-step,consent-step,last-step-finish,f6b,f6d-guards,files-ground}.test.ts src/auth/{close-account,suspended,account-lines}.test.ts src/pr*scan.test.ts src/pr162-opus-2322-s011-gaps.test.ts src/staff/read-shape.test.ts src/accept-marker.test.ts src/calls-warmup-consumer.test.ts src/one-live-call.test.ts src/settings-list.test.ts
echo "baseline exit $?"
for seed in 18004 73 2119; do
  echo "seed $seed"
  S7_SEED="$seed" run_review_tests src/safety/erase/s7-
  echo "exit $?"
done

