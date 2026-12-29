#!/bin/bash
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/projects/yaarian/services/backend || exit 2
export DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian
export YAARIAN_DB_TESTS=1 YAARIAN_TEST_DATABASE=yaarian_t052s7r3a_test
exec 9>/tmp/yaarian-tests-b.lock
flock -w 7000 9 || exit 2
FAULTS=audit:cases ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/checks.config.mjs  > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/audit.log 2>&1
echo audit $?
grep -E " FAIL |^Error:|^AssertionError:| Tests |Duration|WATCHER|CLEANUP|Unhandled|^SyntaxError" /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/audit.log | cut -c1-420 | head -48
FAULTS=parallel:cases,doError:cases,doProof:cases,olderChat:cases,loseBlock:cases,reqCheck:cases ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/checks.config.mjs -t 'opener with the chat' > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/own.log 2>&1
echo own $?
grep -E " FAIL |^Error:|^AssertionError:| Tests |Duration|WATCHER|CLEANUP|Unhandled|^SyntaxError" /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/own.log | cut -c1-420 | head -48
FAULTS=noDecline:cases ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/checks.config.mjs -t 'only declined' > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/decline.log 2>&1
echo decline $?
grep -E " FAIL |^Error:|^AssertionError:| Tests |Duration|WATCHER|CLEANUP|Unhandled|^SyntaxError" /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/decline.log | cut -c1-420 | head -48
FAULTS=old_replica:model,replica:model,missingReport:model ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/checks.config.mjs -t 'seed 1 keeps' > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/compare.log 2>&1
echo compare $?
grep -E " FAIL |^Error:|^AssertionError:| Tests |Duration|WATCHER|CLEANUP|Unhandled|^SyntaxError" /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/compare.log | cut -c1-420 | head -48
FAULTS=o7:safety/erase/call-step,o8:friend-request-end,o11:safety/erase/profile-step,o12:safety/erase/ended,o13:safety/erase/f7-clock ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/checks.config.mjs  > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/anchors.log 2>&1
echo anchors $?
grep -E " FAIL |^Error:|^AssertionError:| Tests |Duration|WATCHER|CLEANUP|Unhandled|^SyntaxError" /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/anchors.log | cut -c1-420 | head -48
FAULTS=hour-1:safety/erase/chat-step+friend-request-end+safety/erase/f7-clock,profileLate:safety/erase/profile-step ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --dir src --config /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/checks.config.mjs  > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/backing.log 2>&1
echo backing $?
grep -E " FAIL |^Error:|^AssertionError:| Tests |Duration|WATCHER|CLEANUP|Unhandled|^SyntaxError" /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/backing.log | cut -c1-420 | head -48
grep -E '^audit |^do|^parallel |^olderChat |^loseBlock |^noDecline |^old_replica |^replica |^missingReport ' /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/marks.log
grep -E '^ FAIL |^Error:|^AssertionError:' /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/stories.log | cut -c1-420
