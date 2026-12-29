set -u
cd projects/yaarian/services/backend
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_TEST_DATABASE=yaarian_t052s7a_test
run_review_tests() {
  ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src "$@"
}
run_review_fault() {
  echo "FAULT $1"
  export S7_FAULT="$1"
  shift
  run_review_tests --config ../../../../data/t052-s7-a/fault.config.mjs "$@"
  echo "FAULT $S7_FAULT exit $?"
}
model=src/safety/erase/s7-model.test.ts
run_review_fault visible "$model" -t "says late"
run_review_fault hidden "$model" -t "says late"
run_review_fault split "$model" src/safety/erase/chat-step.test.ts -t "says late|1,200 messages"
run_review_fault profileOnly "$model" -t "finishes an account"
run_review_fault line "$model" -t "says late"
run_review_fault expiry "$model" -t "finishes an account"
run_review_fault hash "$model" src/auth/small-clean.test.ts -t "finishes an account|keeps sign_in_hash"
run_review_fault evidence "$model" -t "seed 1 "
run_review_fault room "$model" -t "seed 1 "
run_review_fault go "$model" -t "seed 1 "
run_review_fault temporary "$model" src/safety/erase/f7-story.test.ts -t "seed 1 |no pair writes"
run_review_fault endings "$model" src/calls-end-twin.test.ts -t "seed 1 |friend ringing, the caller cancels"
run_review_fault ids src/safety/erase/s7-worlds.test.ts src/friend-request-end.test.ts
unset S7_FAULT
run_review_tests src/safety/erase/{f6b-hold,profile-step,report-call-facts,call-step,line}.test.ts src/consent-s5b-guards.test.ts src/index-shutdown.test.ts src/staff/k3d2-points.test.ts src/talk-schema.test.ts src/erase-migration.test.ts
echo "other guards exit $?"
