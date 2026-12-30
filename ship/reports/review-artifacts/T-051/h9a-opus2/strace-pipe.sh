#!/bin/bash
# Who makes the pipe blocking? The usage word needs no database. Lists the calls that change O_NONBLOCK, and the programs started.
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend || exit 9
strace -f -e trace=execve,fcntl,ioctl -o /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/h9a-opus2/strace.txt \
  timeout 20 node --import tsx src/staff/waiting.ts x 2>&1 | cat
grep -nE "execve|FIONBIO|O_NONBLOCK" /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/h9a-opus2/strace.txt | grep -E "execve|\((0|1|2)," | tail -40
