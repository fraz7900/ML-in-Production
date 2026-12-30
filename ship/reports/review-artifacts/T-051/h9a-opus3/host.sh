#!/bin/bash
# Runs host.ts with this review's own database. Usage, under the lock: host.sh <parts>
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/services/backend || exit 9
export DEPLOY_ENV=test YAARIAN_TEST_DATABASE=yaarian_t051h9a_o3_test
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian # pragma: allowlist secret
node --import tsx /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/data/h9a-opus3/host.ts "$@"
