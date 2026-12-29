#!/bin/bash
# Baseline at the top: shared build, typecheck, lint of tracked files, the three S7 files and the email guard.
W=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus
S=$W/data/t052-s7r2-o
cd $W/projects/yaarian
git rev-parse HEAD
npm run build -w @yaarian/shared > $S/build.log 2>&1; echo "build $?"
npm run typecheck > $S/typecheck-top.log 2>&1; echo "typecheck $?"
npm run lint > $S/lint-top.log 2>&1; echo "lint $?"
cd services/backend
DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s7r2o_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src src/safety/erase/s7-model.test.ts src/safety/erase/s7-worlds.test.ts src/safety/erase/s7-cases.test.ts src/email-confirmed-at.test.ts > $S/base-tests.log 2>&1; echo "tests $?"
