set -eu
cd projects/yaarian
node scripts/check-image.ts > ../../data/j3e-s/self.log
REV=HEAD node ../../data/j3e-s/image.mjs fixture > ../../data/j3e-s/head.log
REV=5973c66e node ../../data/j3e-s/image.mjs fixture > ../../data/j3e-s/old.log || grep 038_account ../../data/j3e-s/old.log
REV=5973c66e BAD=1 node ../../data/j3e-s/image.mjs fixture > ../../data/j3e-s/imagefault.log || grep LOADED ../../data/j3e-s/imagefault.log
cd services/backend
YAARIAN_DB_TESTS=0 DEPLOY_ENV=test YAARIAN_LOCK_SCAN_REPORT=1 ../../node_modules/.bin/vitest run --no-fsModuleCache --no-cache --maxWorkers=1 --no-file-parallelism src/lock-sites --exclude src/lock-sites.one-live-call.test.ts --exclude src/lock-sites.pstatic-s5d2.test.ts --exclude src/lock-sites.talk.test.ts --exclude src/lock-sites.test.ts > ../../../../data/j3e-s/remainder.log
