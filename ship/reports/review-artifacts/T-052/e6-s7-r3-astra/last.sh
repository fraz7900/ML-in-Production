#!/bin/bash
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend || exit 2
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s7r3a_test
exec 9>/tmp/yaarian-tests-b.lock
flock -w 7000 9 || exit 2
FAULTS=old_doError:cases,old_tagged:cases,tagged:cases,old_parallel:cases,noRequest:cases,audit:cases ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/last.config.mjs -t 'opener with the chat|only declined|watcher' > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/verify.log 2>&1
echo verify $?
grep -E " FAIL |^Error:|^AssertionError:| Tests |Duration|WATCHER|CLEANUP|Unhandled|^SyntaxError" /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/verify.log | cut -c1-420 | head -35
FAULTS=micro:model,old_micro:model ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/last.config.mjs -t 'seed 1 keeps' > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/micro.log 2>&1
echo micro $?
grep -E " FAIL |^Error:|^AssertionError:| Tests |Duration|WATCHER|CLEANUP|Unhandled|^SyntaxError" /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/micro.log | cut -c1-420 | head -35
FAULTS=seed7963:model,seed38291:model ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/last.config.mjs -t 'seed [0-9]+ keeps' > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/chance.log 2>&1
echo chance $?
grep -E " FAIL |^Error:|^AssertionError:| Tests |Duration|WATCHER|CLEANUP|Unhandled|^SyntaxError" /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/chance.log | cut -c1-420 | head -35
FAULTS=twentyMinutes:worlds ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/last.config.mjs  > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/times.log 2>&1
echo times $?
grep -E " FAIL |^Error:|^AssertionError:| Tests |Duration|WATCHER|CLEANUP|Unhandled|^SyntaxError" /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/times.log | cut -c1-420 | head -35
flock -u 9
flock -w 7000 9 || exit 2
FAULTS=old_hour1:cases+model,old_hour-1:cases+model,hour1:cases+model,hour-1:cases+model ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/last.config.mjs > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/hours.log 2>&1
echo hours $?
grep -E ' FAIL |^Error:|^AssertionError:| Tests |Duration|Unhandled' /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/hours.log | cut -c1-440
flock -u 9
grep -E 'loaded|changed|SQL exception|backwards|missing|not created|affected|overwrote|^audit ' /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/marks.log | sort -u
grep -E '^AssertionError:' /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/seedfaults.log | cut -c1-440
git status --short
