#!/usr/bin/env bash
# From repo root with dependencies installed. Only scratch fixtures change.
set -eu
A=$(cd "$(dirname "$0")" && pwd)
D=$PWD/data/p2-r2-astra
export TMPDIR=$D/tmp
mkdir -p "$D/mutation" "$TMPDIR"
R=projects/yaarian
M=$R/apps/mobile
git archive d6c1acc "$M"/{docs/two-phone-run.md,scripts/two-phone-run.sh,scripts/check_two_phone_run.py,__tests__/twoPhoneRun.test.ts,package.json} "$R"/{services/backend/src/config.ts,infra/docker-compose.yml,packages/shared/src/common.ts} | tar -x -C "$D/mutation"
for dir in "$R" "$M"; do
  if [[ ! -L "$D/mutation/$dir/node_modules" ]]; then ln -s "$PWD/$dir/node_modules" "$D/mutation/$dir/node_modules"; fi
done
cd "$D/mutation"
sed -i '/ROOM_CLEANUP_ALERT_AGE_SECONDS:/s/default(60)/default(3)/' "$R/services/backend/src/config.ts"
grep ROOM_CLEANUP_ALERT "$R/services/backend/src/config.ts"
python3 -B "$A/p2-r2-astra-runbook.py" Review.test_102 || echo "original exit=$?"
python3 -B "$M/scripts/check_two_phone_run.py" Runbook.test_102 -v
cd "$M"
../../node_modules/.bin/jest --runInBand --runTestsByPath __tests__/twoPhoneRun.test.ts -t '102:'
