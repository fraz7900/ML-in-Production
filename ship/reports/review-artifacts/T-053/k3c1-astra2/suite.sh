set -u
export TSX_DISABLE_CACHE=1
export TMPDIR="$PWD/data/k3c1-astra2"
export XDG_CACHE_HOME="$TMPDIR/cache" npm_config_cache="$TMPDIR/npm" NODE_COMPILE_CACHE="$TMPDIR/node"
export YAARIAN_TEST_DATABASE=yaarian_k3c1s_test YAARIAN_DB_TESTS=1
unset DATABASE_URL REDIS_URL
cd projects/yaarian/services/backend
../../node_modules/.bin/vitest run --config "$TMPDIR/vitest.config.mjs" src/staff/k3c1b.test.ts src/staff/codes.test.ts src/auth/invitations.test.ts --reporter=verbose > ../../../../data/k3c1-astra2/first.log 2>&1
../../node_modules/.bin/vitest run --config "$TMPDIR/vitest.config.mjs" src/auth/ src/staff/ src/lock-sites src/pr*scan.test.ts src/pr162-r2-astra-ids.test.ts src/pr162-opus-2322-s011-gaps.test.ts --exclude src/staff/k3c1b.test.ts --exclude src/staff/codes.test.ts --exclude src/auth/invitations.test.ts --reporter=verbose > ../../../../data/k3c1-astra2/suite.log 2>&1
