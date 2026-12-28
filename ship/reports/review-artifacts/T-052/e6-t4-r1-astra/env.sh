set -eu
cd projects/yaarian/services/backend
export NODE_ENV=test DEPLOY_ENV=test YAARIAN_TEST_DATABASE=yaarian_t052t4a_test YAARIAN_DB_TESTS=1
unset DATABASE_URL
test "$(git rev-parse HEAD)" = 9378616eb92c4ff133825aa52eef09637aca84f5
export NO_COLOR=1
