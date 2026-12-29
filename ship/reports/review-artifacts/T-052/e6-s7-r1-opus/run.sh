# usage, from projects/yaarian/services/backend: bash <scratch>/run.sh <log name> <fault> <files...>   (extra env from the caller)
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-042-195-review-astra/data/t052-s7-o
name="$1"; fault="$2"; shift 2
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_TEST_DATABASE=yaarian_t052s7o_test
export S7O_FAULT="$fault"
flock -w 7000 /tmp/yaarian-tests-a.lock ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --config "$S/faults.config.mjs" --dir src "$@" 2>&1 | tee "$S/$name.log" | grep -aE "AssertionError|✓|✗|×|Tests |Test Files|Duration|Error:" | cut -c1-420 | head -${LINES_MAX:-12}
