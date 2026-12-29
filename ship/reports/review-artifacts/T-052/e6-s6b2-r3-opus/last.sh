# The two green runs with their marks shown, and lint without the ignored data/ folders. Run from services/backend.
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_TEST_DATABASE=yaarian_t052s6r3o_test
D=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-042-195-review-opus/data/t052-s6r3-o
git switch --quiet --detach fc9b9c7d445d7008181e3271a36ba603330179a2 || exit 1
git rev-parse HEAD
ONLY=line-by-moving-clock,late-start-alone ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --silent=false \
  --reporter=verbose --config "$D/faults.config.mjs" > "$D/faults-green.log" 2>&1
echo "green faults exit $?"
cd ../.. && node_modules/.bin/eslint . --ignore-pattern "**/data/**" > "$D/lint-tracked.log" 2>&1
echo "lint without data/ exit $?"
