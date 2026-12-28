#!/bin/bash
# Each fault alone against the builder's t2 tests. Run from projects/yaarian. The names come as arguments.
for fault in "$@"; do
  echo "=== $fault"
  O_FAULT="$fault" YAARIAN_TEST_DATABASE=yaarian_t052t2o_test npm run test -w @yaarian/backend -- \
    --config ../../../../data/t052-t2-o/config.mjs --no-fsModuleCache src/t2-old-calls.test.ts 2>&1 \
    | grep -E "LOADED|   ×|AssertionError|^Error|Tests  |drift|SyntaxError"
done
