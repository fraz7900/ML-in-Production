#!/bin/bash
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus || exit 2
git status --short
git rev-parse HEAD
grep -E '^ FAIL .*hour-1' /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/backing.log | grep 'chat-step\|f7-clock' | head -8
grep -E '^ FAIL .*end\|' /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/stories.log | head -4
grep -E '^ (Working|Test Files)| Tests |Duration|Unhandled|Startup Error' /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/verify.log /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/micro.log /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/chance.log /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/times.log /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/hours.log
grep -E '^audit \{|^tagged |^old_tagged |^noRequest |^old_micro |^micro |^seed7963 |^seed38291 ' /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/marks.log | sort -u
node /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/drop.cjs > /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/drop.log 2>&1
status=$?
cat /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a/drop.log
exit "$status"
