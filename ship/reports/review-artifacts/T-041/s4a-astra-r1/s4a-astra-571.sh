set -eu
export YAARIAN_DB_TESTS=1
exec projects/yaarian/node_modules/.bin/vitest run --globals --maxWorkers=1 --no-file-parallelism --reporter=verbose projects/yaarian/services/backend/src/email-confirmed-at.test.ts projects/yaarian/services/backend/src/account-created-at-privacy.test.ts data/s4a-astra-571.test.ts
