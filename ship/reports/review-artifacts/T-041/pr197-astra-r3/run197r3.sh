set -eu
export YAARIAN_DB_TESTS=1
projects/yaarian/node_modules/.bin/vitest run --globals --maxWorkers=1 --reporter=verbose projects/yaarian/services/backend/src/talk-schema.test.ts data/pr197-r3.test.ts
