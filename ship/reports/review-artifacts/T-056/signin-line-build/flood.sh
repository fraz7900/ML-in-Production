#!/bin/sh
# T-056 flood cells: six cells of 30 s, each with and without the line. Takes test slot b for the whole run.
# T056_SECONDS and T056_SCALE are only for trying the script out.
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/projects/yaarian/services/backend || exit 1
exec flock -w 7000 /tmp/yaarian-tests-b.lock env \
  DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian \
  YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t056sl_test \
  ../../node_modules/.bin/vitest run --config ../../../../data/t056-signin-line/flood.config.mjs
